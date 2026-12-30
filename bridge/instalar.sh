#!/usr/bin/env bash
# Prepara o Wine do Profit (Toro Trader) para a ponte: Python do Windows + bibliotecas COM + registro do RTD.
# Pode rodar de novo sem problema (o que já existe é aproveitado). Precisa de internet na primeira vez.
set -euo pipefail
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-torotrader}"
export WINEDEBUG=-all
WINE="${WINE:-/opt/wine-stable/bin/wine}"
PY_VER=3.12.10
DEST="$WINEPREFIX/drive_c/pyrtd"
PY='C:\pyrtd\python.exe'

[ -d "$WINEPREFIX/drive_c" ] || { echo "prefixo do Wine não encontrado: $WINEPREFIX"; exit 1; }

if [ ! -f "$DEST/python.exe" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  echo "baixando o Python $PY_VER (Windows, versão embutida)..."
  curl -fsSL -o "$tmp/py.zip" "https://www.python.org/ftp/python/$PY_VER/python-$PY_VER-embed-amd64.zip"
  curl -fsSL -o "$tmp/get-pip.py" https://bootstrap.pypa.io/get-pip.py
  mkdir -p "$DEST" && unzip -q -o "$tmp/py.zip" -d "$DEST"
  sed -i 's/^#import site/import site/' "$DEST"/python3*._pth
  cp "$tmp/get-pip.py" "$DEST/"
  "$WINE" "$PY" "C:\\pyrtd\\get-pip.py" --no-warn-script-location
fi
"$WINE" "$PY" -m pip install --no-warn-script-location pywin32 comtypes

# O Profit registra o servidor RTD só no perfil do usuário (HKCU). A parte do Wine que leva as chamadas de um
# processo ao outro só procura no registro global (HKLM): copiamos as entradas das interfaces para lá.
PS='{00020424-0000-0000-C000-000000000046}'   # marshaler de automação (oleaut32)
TL='{EFCFBDCA-78A5-450B-8228-346C4F44D5B8}'   # biblioteca de tipos do Profit
EXE="$("$WINE" reg query "HKCU\\Software\\Classes\\TypeLib\\$TL\\1.0\\0\\win32" /ve 2>/dev/null | sed -n 's/.*REG_SZ *//p' | tr -d '\r' | head -1)"
[ -n "$EXE" ] || { echo "o Profit ainda não registrou o RTD: abra o Profit uma vez e rode de novo."; exit 1; }
for IID in '{A43788C1-D91B-11D3-8F39-00C04F3651B8}' '{EC0E6191-DB51-11D3-8F3E-00C04F3651B8}'; do
  K="HKLM\\Software\\Classes\\Interface\\$IID"
  "$WINE" reg add "$K" /ve /d IRTDUpdateEvent /f >/dev/null
  "$WINE" reg add "$K\\ProxyStubClsid32" /ve /d "$PS" /f >/dev/null
  "$WINE" reg add "$K\\TypeLib" /ve /d "$TL" /f >/dev/null
  "$WINE" reg add "$K\\TypeLib" /v Version /d 1.0 /f >/dev/null
done
K="HKLM\\Software\\Classes\\TypeLib\\$TL\\1.0"
"$WINE" reg add "$K" /ve /d RTDTrading /f >/dev/null
"$WINE" reg add "$K\\0\\win32" /ve /d "$EXE" /f >/dev/null
"$WINE" reg add "$K\\FLAGS" /ve /d 0 /f >/dev/null

# gera o módulo comtypes a partir da biblioteca de tipos do Profit
"$WINE" "$PY" -c "import comtypes.client; comtypes.client.GetModule(('$TL', 1, 0)); print('biblioteca de tipos do Profit: ok')"
echo "pronto. Falta o bridge.json em $DEST (veja bridge/README.md)."
