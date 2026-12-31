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
        for kw in ({"token": "cole-aqui"}, {"token": "curto"}, {"symbols": [], "auto": False}, {"symbols": ["PETR4; x"]}, {"auto": "sim"},
                   {"url": "http://exemplo.com/api"}):
            with self.assertRaises(ValueError, msg=kw):
                p.load_config(self.cfg(**kw))

    def test_auto_ligado_por_padrao_e_dispensa_symbols(self):
        self.assertTrue(p.load_config(self.cfg())["auto"])
        self.assertEqual(p.load_config(self.cfg(symbols=[]))["symbols"], [])
        self.assertFalse(p.load_config(self.cfg(auto=False))["auto"])

    def test_sem_repetidos_e_com_limite(self):
        self.assertEqual(p.load_config(self.cfg(symbols=["PETR4", "petr4", "VALE3", "PETR4"]))["symbols"], ["PETR4", "VALE3"])
        ok = [f"AAAA{i}" for i in range(p.MAX_SYMBOLS)]
        self.assertEqual(len(p.load_config(self.cfg(symbols=ok))["symbols"]), p.MAX_SYMBOLS)
        with self.assertRaises(ValueError):
            p.load_config(self.cfg(symbols=ok + ["BBBB1"]))


class ProfitListTest(unittest.TestCase):
    def test_so_papeis_da_b3(self):
        # os nomes que o Profit guarda no registro; futuros e lixo ficam de fora
        names = ["VALE3_B_0", "BBAS3_B_0", "INDFUT_F_0", "DOLPT_E_0", "BOVA11_B_0", "", "PETR4", "PETR4_B_0 ", None, "BBAS3_B_0"]
        self.assertEqual(p.parse_listed(names), ["BBAS3", "BOVA11", "VALE3"])

    def test_junta_com_o_bridge_json_sem_repetir_e_com_limite(self):
        cfg = {"symbols": ["PETR4", "VALE3"], "auto": True}
        self.assertEqual(p.wanted_symbols(cfg, ["BBAS3", "PETR4"]), (["PETR4", "VALE3", "BBAS3"], []))
        self.assertEqual(p.wanted_symbols({**cfg, "auto": False}, ["BBAS3"]), (["PETR4", "VALE3"], []))
        many = [f"AAAA{i}" for i in range(p.MAX_SYMBOLS)]
        fit, left = p.wanted_symbols(cfg, many)
        self.assertEqual((len(fit), fit[:2], left), (p.MAX_SYMBOLS, ["PETR4", "VALE3"], many[-2:]))

    def test_mudanca_vale_depois_de_duas_leituras_iguais(self):
        reads = [["PETR4"], [], ["BBAS3", "PETR4"], ["BBAS3", "PETR4"], None, ["BBAS3", "PETR4"]]
        lst = p.ProfitList(lambda: reads.pop(0), every=3)
        t = lst.last_check
        self.assertFalse(lst.poll(now=t + 1))  # cedo demais: nem lê
        self.assertEqual(len(reads), 5)
        self.assertFalse(lst.poll(now=t + 4))  # vazia: o Profit apagou a lista para regravar
        self.assertFalse(lst.poll(now=t + 8))
        self.assertEqual(lst.symbols, ["PETR4"])
        self.assertTrue(lst.poll(now=t + 12))
        self.assertEqual(lst.symbols, ["BBAS3", "PETR4"])
        self.assertFalse(lst.poll(now=t + 16))  # não deu para ler: fica a última conhecida
        self.assertEqual(lst.symbols, ["BBAS3", "PETR4"])
        self.assertFalse(lst.poll(now=t + 20))

    def test_sem_a_chave_no_registro_comeca_vazia(self):
        self.assertEqual(p.ProfitList(lambda: None).symbols, [])

    def test_relatorio(self):
        self.assertEqual(p.sync_report({"PETR4": {}, "BBAS3": {}}, {"BBAS3"}), {"profit": True, "listed": ["PETR4", "BBAS3"], "refused": ["BBAS3"]})
        self.assertEqual(p.sync_report(["PETR4"], profit=False), {"profit": False, "listed": ["PETR4"]})


class FakeRtd(p.Rtd):
    """Rtd sem COM: `known` são os nomes que o Profit reconhece."""

    def __init__(self, known):
        self.known, self.topics, self.names, self.next_tid, self.open = known, {}, {}, 1, {}

    def _connect(self, tid, symbol, field):
        assert tid not in self.open, "tópico pedido duas vezes sem desligar"
        self.open[tid] = (self.names[symbol], field)
        return 10.0 if self.names[symbol] in self.known else "Ativo Inv\ufffdlido"

    def _disconnect(self, tid):
        self.open.pop(tid, None)


class OutsideTest(unittest.TestCase):
    REG = """WINE REGISTRY Version 2

[Software\\\\Nelogica\\\\ToroTrader\\\\1.0\\\\Cotation] 1798713725
"ITUB4_B_0"=""

[Software\\\\Nelogica\\\\ToroTrader\\\\1.0\\\\DDE] 1798713725
#time=1dd991393fe6b58
"BBAS3_B_0"=""
"INDFUT_F_0"=""
"PETR4_B_0"=""

[Software\\\\Nelogica\\\\ToroTrader\\\\1.0\\\\DDEIndicators] 1798713725
"VALE3_B_0"=""
"""

    def test_le_a_lista_do_arquivo_do_wine(self):
        self.assertEqual(p.parse_reg_list(self.REG), ["BBAS3", "PETR4"])
        self.assertIsNone(p.parse_reg_list("WINE REGISTRY Version 2\n"))
        self.assertEqual(p.parse_reg_list(self.REG.split("#time")[0]), [])  # a lista existe, vazia

    def test_espera_avisa_o_prophet_e_volta_quando_o_profit_abre(self):
        d = tempfile.mkdtemp()
        self.addCleanup(lambda: __import__("shutil").rmtree(d, ignore_errors=True))
        os.makedirs(os.path.join(d, "drive_c", "pyrtd"))
        with open(os.path.join(d, "user.reg"), "w", encoding="latin-1") as f:
            f.write(self.REG)
        with open(os.path.join(d, "drive_c", "pyrtd", "bridge.json"), "w", encoding="utf-8") as f:
            json.dump({"url": "http://127.0.0.1:1/x", "token": "a" * 32, "symbols": ["VALE3"]}, f)
        sent, opened = [], iter([False, False, True])
        from unittest import mock
        with mock.patch.multiple(p, post=lambda *a: (sent.append(a[2:]), (True, ""))[1], LOGIN_POLL_S=0, profit_running_outside=lambda: next(opened)):
            p.wait_outside(d)
        self.assertEqual(sent, [(None, {"profit": False, "listed": ["VALE3", "BBAS3", "PETR4"]})])


class LoginGateTest(unittest.TestCase):
    def test_so_libera_depois_do_login(self):
        g = p.LoginGate(settle=20)
        self.assertFalse(g.ready(False, False, 0))    # fechado
        self.assertFalse(g.ready(True, False, 2))     # abriu; a tela de login ainda não apareceu
        self.assertFalse(g.ready(True, True, 8))      # tela de login
        self.assertFalse(g.ready(True, True, 128))    # dois minutos nela
        self.assertFalse(g.ready(True, False, 130))   # entrou: espera assentar
        self.assertFalse(g.ready(True, False, 149))
        self.assertTrue(g.ready(True, False, 150))
        self.assertTrue(g.ready(True, False, 500))    # erro no meio do dia não faz esperar de novo
        self.assertFalse(g.ready(False, False, 510))  # fechou: recomeça
        self.assertFalse(g.ready(True, False, 520))

    def test_falha_ao_conectar_encerra_a_sessao(self):
        src = open(p.__file__, encoding="utf-8").read()
        init = src[src.index("class Rtd:"):src.index("    def _connect(self")]
        self.assertIn("self.close()", init)


class NameTest(unittest.TestCase):
    def names(self, rtd):
        return {n for n, _ in rtd.open.values()}

    def test_codigo_curto_quando_o_profit_conhece(self):
        r = FakeRtd({"PETR4", "PETR4_B_0"})
        self.assertEqual({v for _, _, v in r.add("PETR4")}, {10.0})
        self.assertEqual((self.names(r), len(r.open)), ({"PETR4"}, len(p.FIELDS)))

    def test_recusado_tenta_o_nome_completo(self):
        r = FakeRtd({"BBAS3_B_0"})
        out = r.add("BBAS3")
        self.assertEqual({(s, v) for s, _, v in out}, {("BBAS3", 10.0)})  # para o resto da ponte continua sendo BBAS3
        self.assertEqual((self.names(r), len(r.open)), ({"BBAS3_B_0"}, len(p.FIELDS)))
        r.remove("BBAS3")
        self.assertEqual((r.open, r.topics, r.names), ({}, {}, {}))

    def test_recusado_dos_dois_jeitos_e_depois_aceito(self):
        r = FakeRtd(set())
        b = p.Book(["BBAS3"])
        for s, f, v in r.add("BBAS3"):
            b.set(s, f, v)
        self.assertEqual((b.invalid, self.names(r), len(r.open)), ({"BBAS3"}, {"BBAS3"}, len(p.FIELDS)))
        r.known.add("BBAS3")
        p.retry_invalid(b, r)
        self.assertEqual((b.invalid, b.snapshot("BBAS3")["last"], len(r.open)), (set(), 10.0, len(p.FIELDS)))

    def test_lista_mudou(self):
        r = FakeRtd({"PETR4", "BBAS3", "VALE3"})
        b = p.Book(["PETR4", "VALE3"])
        for s in b.data:
            r.add(s)
        self.assertTrue(p.apply_symbols(["PETR4", "BBAS3"], b, r))
        self.assertEqual((sorted(b.data), self.names(r)), (["BBAS3", "PETR4"], {"PETR4", "BBAS3"}))
        self.assertFalse(p.apply_symbols(["PETR4", "BBAS3"], b, r))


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
