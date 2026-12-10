# PX-Fitness brand assets

- `px-logo-original.jpg`: the client's logo as supplied (white on black).
- `px-logo-white.png`: same logo, white on transparent (made from the original).
- `frame.svg` / `frame-square.svg`: dark tile with the orange gradient border (rounded / square for iOS, which rounds it itself).
- App icons in `public/` = his logo on black (black and white, no border). `public/px-logo-white.png` is used by the bounce background and screensaver.

```
rsvg-convert -w 512 frame.svg -o /tmp/f.png
convert px-logo-white.png -resize 379x379 /tmp/l.png
convert /tmp/f.png /tmp/l.png -gravity center -composite ../public/icon-512.png
```
