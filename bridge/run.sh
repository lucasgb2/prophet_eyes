#!/usr/bin/env bash
# Mantém a ponte do Profit rodando: se ela cair, sobe de novo em 10 s.
# Com o Profit fechado, espera fora do Wine: assim o Wine desliga junto com o Profit e a próxima abertura começa limpa.
# Usa o Wine e o prefixo do Profit (Toro Trader). Mude com WINEPREFIX / WINE, se for outro.
set -u
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-torotrader}"
export WINEDEBUG="${WINEDEBUG:--all}"
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8
WINE="${WINE:-/opt/wine-stable/bin/wine}"     # o mesmo Wine que roda o Profit (versões diferentes brigam pelo wineserver)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="Z:$(printf '%s' "$HERE/profit_rtd.py" | tr / '\\')"

child=0
trap '[ "$child" -gt 0 ] && kill "$child" 2>/dev/null; exit 0' TERM INT

while true; do
  python3 "$HERE/profit_rtd.py" --wait "$WINEPREFIX" &
  child=$!
  if ! wait "$child"; then child=0; sleep 10; continue; fi
  "$WINE" 'C:\pyrtd\python.exe' -u "$SCRIPT" "$@" &
  child=$!
  wait "$child"; code=$?
  echo "$(date '+%F %T') a ponte parou (código $code); subindo de novo em 10 s"
  child=0
  sleep 10
done
