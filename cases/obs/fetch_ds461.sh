#!/bin/sh
# Download NCAR GDEX ds461.0 daily tar files one at a time, keep only the land SYNOPs inside a box
# (ds461_extract), and delete the download. Resumes: a day whose CSV exists is skipped.
#   fetch_ds461.sh <first YYYY-MM-DD> <last YYYY-MM-DD> <out dir> <extractor> [south north west east]
set -u
first=$1; last=$2; out=$3; ex=$4; box="${5:--9} ${6:--5.5} ${7:-105} ${8:-115}"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
d=$first
while [ "$(date -j -f %Y-%m-%d "$d" +%Y%m%d)" -le "$(date -j -f %Y-%m-%d "$last" +%Y%m%d)" ]; do
  ymd=$(date -j -f %Y-%m-%d "$d" +%Y%m%d); y=${ymd%????}
  if [ ! -s "$out/$ymd.csv" ]; then
    ok=0
    for try in 1 2 3 4 5; do
      if curl -sfL -m 600 -A "klimatikal-validation/1.0" -o "$tmp/x.tar.gz" \
           "https://data.gdex.ucar.edu/d461000/tarfiles/$y/gdassfcobs.$ymd.tar.gz"; then ok=1; break; fi
      sleep $((try * 30))
    done
    if [ $ok = 1 ] && (cd "$tmp" && tar xzf x.tar.gz --include='*adpsfc*'); then
      for f in "$tmp"/gdas.adpsfc.*.bufr; do "$ex" "$f" $box; done > "$out/$ymd.part" && mv "$out/$ymd.part" "$out/$ymd.csv"
      echo "$ymd $(wc -l < "$out/$ymd.csv") rows"
    else
      echo "$ymd FAILED"
    fi
    rm -f "$tmp"/*
  fi
  d=$(date -j -v+1d -f %Y-%m-%d "$d" +%Y-%m-%d)
done
