#!/usr/bin/env bash
# Generate 3 abstract cyber-tech images for the AI approach section.
# 100% generated from scratch - no source photos.
# Output: /public/img/ai/approach-{diagnostico,implementacion,operacion}.webp
# Plus -960 and -1920 variants per concept.

set -euo pipefail

OUT=/home/claude/comway-FINAL/public/img/ai
TMP=$(mktemp -d)
trap "rm -rf $TMP" EXIT

W=1280; H=720

FONT_SANS="/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_BOLD="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_MONO="/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

# ----- Common: dark cyber-tech gradient background -----
make_bg() {
  local out=$1
  # Diagonal-ish gradient using two layers
  convert -size ${W}x${H} \
    gradient:'#001025-#001F3F' \
    \( -size ${W}x${H} gradient:'#00152B-transparent' -rotate 0 \) \
    -compose multiply -composite \
    "$out"
}

# Subtle grid overlay (very faint)
add_grid() {
  local img=$1
  local cmd="convert $img -fill none -stroke '#0a3a5a' -strokewidth 1"
  for x in $(seq 80 80 $((W-1))); do
    cmd="$cmd -draw \"line $x,0 $x,$H\""
  done
  for y in $(seq 80 80 $((H-1))); do
    cmd="$cmd -draw \"line 0,$y $W,$y\""
  done
  cmd="$cmd $img"
  eval "$cmd"
}

# ============================================================
# 1. DIAGNOSTICO - Discovery / Audit / Analysis
# ============================================================
gen_diagnostico() {
  local out=$TMP/diagnostico.png
  make_bg "$out"
  add_grid "$out"

  # Magnifier (right side): big translucent circle + handle
  # Center 920,360 radius 180
  convert "$out" \
    -fill 'rgba(0,255,255,0.05)' -stroke '#00FFFF' -strokewidth 3 \
    -draw "circle 920,360 920,180" \
    -fill none -stroke '#00FFFF' -strokewidth 6 \
    -draw "line 1050,490 1180,620" \
    -fill 'rgba(0,255,255,0.08)' -stroke 'none' \
    -draw "circle 920,360 920,200" \
    "$out"

  # Inner reticle inside lens
  convert "$out" \
    -fill none -stroke '#00FFFF' -strokewidth 1 \
    -draw "line 760,360 1080,360" \
    -draw "line 920,200 920,520" \
    -stroke '#1E90FF' -strokewidth 1 \
    -draw "circle 920,360 920,260" \
    "$out"

  # Audit checklist (left): 5 rows with checkbox + line + green check
  local y=180
  for i in 1 2 3 4 5; do
    local rx1=80; local rx2=560; local ry1=$y; local ry2=$((y+44))
    # Box outline
    convert "$out" \
      -fill 'rgba(0,255,255,0.04)' -stroke '#00FFFF' -strokewidth 2 \
      -draw "roundrectangle $rx1,$ry1 $rx2,$ry2 6,6" \
      "$out"
    # Inner "text line" stub
    convert "$out" \
      -fill '#00FFFF' -stroke 'none' \
      -draw "rectangle $((rx1+20)),$((ry1+18)) $((rx1+200)),$((ry1+24))" \
      -fill '#1E90FF' -draw "rectangle $((rx1+220)),$((ry1+18)) $((rx1+360)),$((ry1+24))" \
      "$out"
    # Green check (only first 3)
    if [ $i -le 3 ]; then
      convert "$out" \
        -fill none -stroke '#00FF88' -strokewidth 3 \
        -draw "polyline $((rx2-50)),$((ry1+22)) $((rx2-38)),$((ry1+34)) $((rx2-18)),$((ry1+12))" \
        "$out"
    else
      # pending: cyan dot
      convert "$out" \
        -fill '#00FFFF' -stroke 'none' \
        -draw "circle $((rx2-30)),$((ry1+22)) $((rx2-26)),$((ry1+22))" \
        "$out"
    fi
    y=$((y+72))
  done

  # Data points scattered + connecting lines
  convert "$out" \
    -fill 'rgba(0,255,255,0.6)' -stroke 'none' \
    -draw "circle 720,140 724,140" \
    -draw "circle 1100,180 1104,180" \
    -draw "circle 800,560 804,560" \
    -draw "circle 1080,580 1084,580" \
    -draw "circle 660,650 664,650" \
    -fill none -stroke 'rgba(0,255,255,0.25)' -strokewidth 1 \
    -draw "line 720,140 920,360" \
    -draw "line 1100,180 920,360" \
    -draw "line 800,560 920,360" \
    -draw "line 1080,580 920,360" \
    -draw "line 660,650 920,360" \
    "$out"

  # Top label
  convert "$out" \
    -font "$FONT_MONO" -pointsize 16 -fill '#00FFFF' \
    -draw "text 80,90 'AI · DISCOVERY'" \
    -font "$FONT_SANS" -pointsize 12 -fill 'rgba(255,255,255,0.4)' \
    -draw "text 80,110 'Audit & Analysis Phase'" \
    "$out"

  echo "$out"
}

# ============================================================
# 2. IMPLEMENTACION - Build / Code / Neural Network
# ============================================================
gen_implementacion() {
  local out=$TMP/implementacion.png
  make_bg "$out"
  add_grid "$out"

  # Neural network: 3 layers vertical (left side)
  # Layer 1: 4 nodes (x=200), Layer 2: 6 nodes (x=380), Layer 3: 4 nodes (x=560)
  local L1_X=200; local L2_X=380; local L3_X=560
  local L1_Y=(220 340 460 580)
  local L2_Y=(160 248 336 424 512 600)
  local L3_Y=(220 340 460 580)

  # Connections layer1 -> layer2
  for y1 in "${L1_Y[@]}"; do
    for y2 in "${L2_Y[@]}"; do
      convert "$out" -fill none -stroke 'rgba(0,255,255,0.18)' -strokewidth 1 \
        -draw "line $L1_X,$y1 $L2_X,$y2" "$out"
    done
  done
  # Connections layer2 -> layer3
  for y2 in "${L2_Y[@]}"; do
    for y3 in "${L3_Y[@]}"; do
      convert "$out" -fill none -stroke 'rgba(30,144,255,0.18)' -strokewidth 1 \
        -draw "line $L2_X,$y2 $L3_X,$y3" "$out"
    done
  done
  # Highlight a few "active" connections
  convert "$out" -fill none -stroke 'rgba(0,255,255,0.7)' -strokewidth 2 \
    -draw "line $L1_X,340 $L2_X,336" \
    -draw "line $L2_X,336 $L3_X,340" \
    -draw "line $L1_X,460 $L2_X,424" \
    -draw "line $L2_X,424 $L3_X,460" \
    "$out"

  # Nodes
  for y in "${L1_Y[@]}"; do
    convert "$out" -fill '#001F3F' -stroke '#00FFFF' -strokewidth 2 \
      -draw "circle $L1_X,$y $((L1_X+14)),$y" "$out"
  done
  for y in "${L2_Y[@]}"; do
    convert "$out" -fill '#001F3F' -stroke '#00FFFF' -strokewidth 2 \
      -draw "circle $L2_X,$y $((L2_X+14)),$y" "$out"
  done
  for y in "${L3_Y[@]}"; do
    convert "$out" -fill '#001F3F' -stroke '#1E90FF' -strokewidth 2 \
      -draw "circle $L3_X,$y $((L3_X+14)),$y" "$out"
  done
  # Glowing active nodes
  convert "$out" \
    -fill '#00FFFF' -stroke 'none' -draw "circle $L2_X,336 $((L2_X+6)),336" \
    -fill '#00FFFF' -stroke 'none' -draw "circle $L2_X,424 $((L2_X+6)),424" \
    "$out"

  # Code block (right): IDE-like panel
  # Panel 700,180 -> 1200,600
  convert "$out" \
    -fill 'rgba(0,30,60,0.6)' -stroke '#1E90FF' -strokewidth 2 \
    -draw "roundrectangle 700,180 1200,600 8,8" \
    "$out"
  # Header bar of panel
  convert "$out" \
    -fill 'rgba(30,144,255,0.25)' -stroke 'none' \
    -draw "roundrectangle 700,180 1200,212 8,8" \
    -fill 'rgba(30,144,255,0.25)' -draw "rectangle 700,200 1200,212" \
    -fill '#FF5F56' -stroke 'none' -draw "circle 720,196 724,196" \
    -fill '#FFBD2E' -draw "circle 740,196 744,196" \
    -fill '#27C93F' -draw "circle 760,196 764,196" \
    -font "$FONT_MONO" -pointsize 12 -fill 'rgba(255,255,255,0.5)' \
    -draw "text 800,200 'model.train.py'" \
    "$out"

  # Code lines (mock: rectangles of varying width)
  local cy=240
  local widths=(280 220 340 180 360 240 200)
  local colors=('#00FFFF' '#1E90FF' '#FFFFFF' '#00FFFF' '#1E90FF' '#FFFFFF' '#00FFFF')
  local indents=(0 20 20 40 40 20 0)
  local i=0
  for w in "${widths[@]}"; do
    local cx=$((720 + ${indents[$i]}))
    local cw=$((cx + ${widths[$i]}))
    # line number
    convert "$out" -font "$FONT_MONO" -pointsize 12 -fill 'rgba(255,255,255,0.3)' \
      -draw "text 712,$((cy+8)) '$((i+1))'" "$out"
    convert "$out" -fill "${colors[$i]}" -stroke 'none' \
      -draw "rectangle $cx,$cy $cw,$((cy+6))" "$out"
    cy=$((cy+44))
    i=$((i+1))
  done
  # Highlight current line (line 4)
  convert "$out" \
    -fill 'rgba(0,255,255,0.10)' -stroke 'none' \
    -draw "rectangle 705,372 1195,400" \
    "$out"

  # Terminal prompt at top
  convert "$out" \
    -fill 'rgba(0,40,80,0.55)' -stroke '#00FFFF' -strokewidth 1 \
    -draw "roundrectangle 700,120 1000,156 4,4" \
    -font "$FONT_MONO" -pointsize 14 -fill '#00FFFF' \
    -draw "text 712,143 '>_ deploy --env=prod'" \
    "$out"

  # Top label
  convert "$out" \
    -font "$FONT_MONO" -pointsize 16 -fill '#00FFFF' \
    -draw "text 80,90 'AI · IMPLEMENTATION'" \
    -font "$FONT_SANS" -pointsize 12 -fill 'rgba(255,255,255,0.4)' \
    -draw "text 80,110 'Build & Train Phase'" \
    "$out"

  echo "$out"
}

# ============================================================
# 3. OPERACION - Monitoring / Live Dashboard
# ============================================================
gen_operacion() {
  local out=$TMP/operacion.png
  make_bg "$out"
  add_grid "$out"

  # 3 KPI cards (top row)
  # Card dims ~ 340x140, gap 40
  local card_y=160
  local card_h=160
  local cards=(80 480 880)
  local kpi_vals=("99.97%" "12/12" "3 alerts")
  local kpi_labels=("UPTIME" "SERVICES OK" "ACTIVE NOW")
  local kpi_color=('#00FFFF' '#00FF88' '#FFAA00')
  local i=0
  for cx in "${cards[@]}"; do
    local cw=$((cx+320))
    local ch=$((card_y+card_h))
    convert "$out" \
      -fill 'rgba(0,30,60,0.5)' -stroke '#00FFFF' -strokewidth 2 \
      -draw "roundrectangle $cx,$card_y $cw,$ch 10,10" \
      "$out"
    # Value (big)
    convert "$out" \
      -font "$FONT_BOLD" -pointsize 56 -fill '#FFFFFF' \
      -draw "text $((cx+24)),$((card_y+82)) '${kpi_vals[$i]}'" \
      "$out"
    # Label (small, cyan)
    convert "$out" \
      -font "$FONT_MONO" -pointsize 13 -fill "${kpi_color[$i]}" \
      -draw "text $((cx+24)),$((card_y+120)) '${kpi_labels[$i]}'" \
      "$out"
    # Top-right status dot
    convert "$out" \
      -fill "${kpi_color[$i]}" -stroke 'none' \
      -draw "circle $((cw-24)),$((card_y+24)) $((cw-18)),$((card_y+24))" \
      "$out"
    i=$((i+1))
  done

  # Line chart (bottom area)
  # Chart frame: 80,380 -> 1200,650
  local cx1=80; local cy1=380; local cx2=1200; local cy2=650
  convert "$out" \
    -fill 'rgba(0,30,60,0.4)' -stroke '#1E90FF' -strokewidth 1 \
    -draw "roundrectangle $cx1,$cy1 $cx2,$cy2 8,8" \
    "$out"
  # Horizontal grid lines inside chart
  for gy in 450 520 590; do
    convert "$out" -fill none -stroke 'rgba(30,144,255,0.2)' -strokewidth 1 \
      -draw "line 100,$gy 1180,$gy" "$out"
  done

  # Chart line: ascending wavy
  # Generate a polyline
  local pts="100,600 180,580 260,565 340,540 420,545 500,510 580,500 660,470 740,450 820,455 900,420 980,400 1060,395 1140,420 1180,440"
  # area fill below line (close to bottom)
  convert "$out" \
    -fill 'rgba(0,255,255,0.12)' -stroke 'none' \
    -draw "polygon $pts 1180,640 100,640" \
    "$out"
  # line on top
  convert "$out" \
    -fill none -stroke '#00FFFF' -strokewidth 3 \
    -draw "polyline $pts" \
    "$out"
  # Data point dots at each vertex
  for pt in $pts; do
    local px=${pt%,*}; local py=${pt#*,}
    convert "$out" -fill '#00FFFF' -stroke 'none' \
      -draw "circle $px,$py $((px+3)),$py" "$out"
  done
  # Latest point highlighted
  convert "$out" \
    -fill '#00FFFF' -stroke '#FFFFFF' -strokewidth 2 \
    -draw "circle 1140,420 1146,420" \
    "$out"

  # Status dots row (below chart inside frame)
  convert "$out" \
    -font "$FONT_MONO" -pointsize 11 -fill 'rgba(255,255,255,0.5)' \
    -draw "text 100,400 'REQUESTS / SEC · LIVE'" \
    "$out"

  # Top label with pulsing red dot
  convert "$out" \
    -font "$FONT_MONO" -pointsize 16 -fill '#00FFFF' \
    -draw "text 80,90 'AI · OPERATION · LIVE'" \
    -fill '#FF3355' -stroke 'none' \
    -draw "circle 290,84 295,84" \
    -fill 'rgba(255,51,85,0.3)' \
    -draw "circle 290,84 300,84" \
    -font "$FONT_SANS" -pointsize 12 -fill 'rgba(255,255,255,0.4)' \
    -draw "text 80,110 'Monitoring & Operations'" \
    "$out"

  echo "$out"
}

# ============================================================
# Encode helper: PNG -> WebP at 3 sizes
# ============================================================
encode_variants() {
  local src=$1; local name=$2
  # 1280 default
  cwebp -q 85 -mt "$src" -o "$OUT/${name}.webp" 2>/dev/null
  # 1920
  convert "$src" -resize 1920x1080 "$TMP/${name}-1920.png"
  cwebp -q 85 -mt "$TMP/${name}-1920.png" -o "$OUT/${name}-1920.webp" 2>/dev/null
  # 960
  convert "$src" -resize 960x540 "$TMP/${name}-960.png"
  cwebp -q 82 -mt "$TMP/${name}-960.png" -o "$OUT/${name}-960.webp" 2>/dev/null
}

mkdir -p "$OUT"

echo "[1/3] diagnostico..."
D=$(gen_diagnostico)
encode_variants "$D" "approach-diagnostico"

echo "[2/3] implementacion..."
I=$(gen_implementacion)
encode_variants "$I" "approach-implementacion"

echo "[3/3] operacion..."
O=$(gen_operacion)
encode_variants "$O" "approach-operacion"

echo "Done."
ls -la "$OUT"/approach-*.webp
du -sh "$OUT"/approach-*.webp | tail -10
