"""Testes da lógica pura da ponte (sem Wine nem COM):  python3 -m unittest bridge/test_profit_rtd.py"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import profit_rtd as p


class BookTest(unittest.TestCase):
    def test_snapshot_exige_preco(self):
        b = p.Book(["PETR4"])
        b.set("PETR4", "open", 41.0)
        self.assertIsNone(b.snapshot("PETR4"))
        b.set("PETR4", "last", 0.0)  # antes da abertura o RTD pode mandar zero
        self.assertIsNone(b.snapshot("PETR4"))
        b.set("PETR4", "last", 42.16)
        self.assertEqual(b.snapshot("PETR4"), {"symbol": "PETR4", "open": 41.0, "last": 42.16})

    def test_valores_invalidos_sao_ignorados(self):
        b = p.Book(["PETR4"])
        for bad in (None, "", "#N/D", float("nan"), float("inf"), -1, True):
            self.assertFalse(b.set("PETR4", "last", bad), bad)
        self.assertFalse(b.set("PETR4", "hor", "25h"))
        self.assertFalse(b.set("VALE3", "last", 60.0))  # papel que não foi pedido
        self.assertEqual(b.dirty, set())
        self.assertTrue(b.set("PETR4", "hor", "17:32:58"))

    def test_so_o_que_mudou(self):
        b = p.Book(["PETR4", "VALE3"])
        b.set("PETR4", "last", 42.0)
        b.set("VALE3", "last", 60.0)
        self.assertEqual([s["symbol"] for s in b.take_dirty()], ["PETR4", "VALE3"])
        self.assertEqual(b.take_dirty(), [])
        b.set("PETR4", "last", 42.0)  # mesmo valor: não é mudança
        self.assertEqual(b.take_dirty(), [])
        b.set("VALE3", "last", 60.1)
        self.assertEqual([s["last"] for s in b.take_dirty()], [60.1])
        self.assertEqual(len(b.everything()), 2)

    def test_hor_e_texto(self):
        b = p.Book(["PETR4"])
        b.set("PETR4", "last", 42.0)
        b.set("PETR4", "hor", "17:32:58")
        self.assertEqual(b.snapshot("PETR4")["hor"], "17:32:58")


class InvalidAssetTest(unittest.TestCase):
    def test_reconhece_ativo_invalido(self):
        # o Profit manda o texto em ANSI; o acento pode chegar quebrado, então só o começo importa
        for v in ("Ativo Inválido", "Ativo Inv\ufffdlido", " ativo inválido "):
            self.assertTrue(p.is_invalid_asset(v), v)
        for v in ("#N/D", "17:32:58", "", None, 42.1, True):
            self.assertFalse(p.is_invalid_asset(v), v)

    def test_book_marca_e_desmarca(self):
        b = p.Book(["PETR4", "BOVA11"])
        b.set("BOVA11", "last", "Ativo Inv\ufffdlido")
        b.set("BOVA11", "open", "Ativo Inv\ufffdlido")
        self.assertEqual(b.invalid, {"BOVA11"})
        self.assertEqual(b.everything(), [])  # inválido não gera cotação
        b.set("BOVA11", "last", "#N/D")  # outro texto de erro não muda o estado
        self.assertEqual(b.invalid, {"BOVA11"})
        b.set("BOVA11", "last", 130.5)  # o Profit passou a ter o papel
        self.assertEqual(b.invalid, set())
        self.assertEqual([s["symbol"] for s in b.everything()], ["BOVA11"])

    def test_papel_nao_pedido_nao_entra(self):
        b = p.Book(["PETR4"])
        b.set("ZZZZ3", "last", "Ativo Inv\ufffdlido")
        self.assertEqual(b.invalid, set())


class SymbolsTest(unittest.TestCase):
    def test_diff(self):
        self.assertEqual(p.diff_symbols(["PETR4", "VALE3"], ["PETR4", "BOVA11", "ITUB4"]), (["BOVA11", "ITUB4"], ["VALE3"]))
        self.assertEqual(p.diff_symbols(["PETR4"], ["PETR4"]), ([], []))

    def test_book_add_remove(self):
        b = p.Book(["PETR4", "VALE3"])
        b.set("VALE3", "last", 54.8)
        b.set("VALE3", "open", "Ativo Inv\ufffdlido")
        b.remove("VALE3")
        self.assertEqual((list(b.data), b.dirty, b.invalid), (["PETR4"], set(), set()))
        b.add("BOVA11")
        b.add("PETR4")  # já existe: não apaga o que há
        b.set("PETR4", "last", 42.0)
        b.add("PETR4")
        self.assertEqual(b.snapshot("PETR4")["last"], 42.0)
        self.assertEqual(sorted(b.data), ["BOVA11", "PETR4"])
        b.set("VALE3", "last", 55.0)  # removido: ignorado
        self.assertNotIn("VALE3", b.data)


class RefreshTest(unittest.TestCase):
    def test_formatos(self):
        self.assertEqual(p.parse_refresh(((9, 1), ("17:32:59", 42.15))), [(9, "17:32:59"), (1, 42.15)])
        self.assertEqual(p.parse_refresh(((), ())), [])
        self.assertEqual(p.parse_refresh(None), [])
        self.assertEqual(p.parse_refresh(5), [])


class ConfigTest(unittest.TestCase):
    def cfg(self, **kw):
        base = {"url": "http://127.0.0.1:3010/api/ingest/quotes", "token": "a" * 32, "symbols": ["petr4", "VALE3"]}
        base.update(kw)
        f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
        json.dump(base, f)
        f.close()
        self.addCleanup(os.unlink, f.name)
        return f.name

    def test_valida(self):
        c = p.load_config(self.cfg())
        self.assertEqual(c["symbols"], ["PETR4", "VALE3"])

    def test_recusa_o_que_esta_errado(self):
        for kw in ({"token": "cole-aqui"}, {"token": "curto"}, {"symbols": []}, {"symbols": ["PETR4; x"]},
                   {"url": "http://exemplo.com/api"}):
            with self.assertRaises(ValueError, msg=kw):
                p.load_config(self.cfg(**kw))

    def test_sem_repetidos_e_com_limite(self):
        self.assertEqual(p.load_config(self.cfg(symbols=["PETR4", "petr4", "VALE3", "PETR4"]))["symbols"], ["PETR4", "VALE3"])
        ok = [f"AAAA{i}" for i in range(p.MAX_SYMBOLS)]
        self.assertEqual(len(p.load_config(self.cfg(symbols=ok))["symbols"]), p.MAX_SYMBOLS)
        with self.assertRaises(ValueError):
            p.load_config(self.cfg(symbols=ok + ["BBBB1"]))


class WatcherTest(unittest.TestCase):
    def setUp(self):
        d = tempfile.mkdtemp()
        self.addCleanup(lambda: __import__("shutil").rmtree(d, ignore_errors=True))
        self.path = os.path.join(d, "bridge.json")
        self.n = 0
        self.write(["PETR4", "VALE3"])
        self.w = p.ConfigWatcher(self.path, p.load_config(self.path), every=5)

    def write(self, symbols, raw=None):
        with open(self.path, "w", encoding="utf-8") as f:
            f.write(raw if raw is not None else json.dumps(
                {"url": "http://127.0.0.1:3010/api/ingest/quotes", "token": "a" * 32, "symbols": symbols}))
        self.n += 1
        os.utime(self.path, ns=(10**18 + self.n * 10**9, 10**18 + self.n * 10**9))  # mtime sempre diferente

    def test_sem_mudanca(self):
        t = self.w.last_check
        self.assertFalse(self.w.poll(force=True))
        self.assertFalse(self.w.poll(now=t + 6))

    def test_le_a_mudanca_so_depois_do_intervalo(self):
        t = self.w.last_check
        self.write(["PETR4", "VALE3", "BOVA11"])
        self.assertFalse(self.w.poll(now=t + 1))  # cedo demais
        self.assertEqual(self.w.cfg["symbols"], ["PETR4", "VALE3"])
        self.assertTrue(self.w.poll(now=t + 6))
        self.assertEqual(self.w.cfg["symbols"], ["PETR4", "VALE3", "BOVA11"])
        self.assertFalse(self.w.poll(now=t + 12))  # já lido

    def test_arquivo_invalido_mantem_o_anterior_e_recupera(self):
        t = self.w.last_check
        self.write(None, raw='{"symbols": ["PETR4",')  # salvo pela metade
        self.assertFalse(self.w.poll(now=t + 6))
        self.assertEqual(self.w.cfg["symbols"], ["PETR4", "VALE3"])
        self.write(["PETR4"])
        self.assertTrue(self.w.poll(now=t + 12))
        self.assertEqual(self.w.cfg["symbols"], ["PETR4"])

    def test_papel_com_codigo_ruim_mantem_o_anterior(self):
        t = self.w.last_check
        self.write(["PETR4; DROP"])
        self.assertFalse(self.w.poll(now=t + 6))
        self.assertEqual(self.w.cfg["symbols"], ["PETR4", "VALE3"])

    def test_salvar_igual_nao_conta_como_mudanca(self):
        t = self.w.last_check
        self.write(["PETR4", "VALE3"])
        self.assertFalse(self.w.poll(now=t + 6))

    def test_arquivo_apagado_e_ignorado(self):
        t = self.w.last_check
        os.unlink(self.path)
        self.assertFalse(self.w.poll(now=t + 6))
        self.assertEqual(self.w.cfg["symbols"], ["PETR4", "VALE3"])


if __name__ == "__main__":
    unittest.main()
