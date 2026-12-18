# Darts scoring

Three USB cameras around the board, looking across its face (like Autodarts-style rigs), plugged into the PC that runs Chrome.

1. **Cameras tab**: Find cameras, pick one per slot. On each preview click the line where darts enter the board, and tick "Darts point up" if the darts stick up from that line in the picture. The red mark shows where the app thinks a dart tip is.
2. **Calibrate tab**: with an empty board, push a dart into each highlighted target (11 in all), step away, then pull it out. Each dart is measured against the empty board, and measured again every time things go still, so a hand still holding the dart is replaced by the clean view. The app solves where each camera is and reports how many calibration darts it would have scored correctly. Press Show on any dart to see what each camera saw, with the tip marked in red; click the picture to move a wrong mark, and it solves again.
3. **Play tab**: 501/301 (double out), 501 straight out, Cricket, Around the clock. Darts are scored when things stop moving; pulling the darts out ends the turn. Tap the board to add a dart, Undo to remove a wrong one. Optional voice caller.

How it works: each camera only needs the horizontal pixel where the dart meets the board. A calibrated camera turns that pixel into a line across the board; the lines from 2 or 3 cameras cross at the dart (src/darts/camModel.ts). Detection compares each frame with the board before the dart (src/darts/detect.ts, engine.ts).

Tip finding (detect.ts): the changed pixels are grouped by the busiest columns near the board line, then a line is fitted through the part nearest the board (point and barrel, not the flight). The tip is the visible end of that line, extended a little to the surface line if the steel point faded out. Pictures are analysed at 640 px wide; calibrations made at 320 px are scaled automatically.

Camera models (camModel.ts): calibration fits both a side-on camera (in the board plane) and a general any-angle camera (u = (h0 x + h1 y + h2)/(h3 x + h4 y + 1), for cameras in front of the board looking at it, like Russell's), and keeps whichever fits better.

Cameras that look down on the board (like Russell's): put the yellow line just below the bottom of the board, tick "Darts point up", and set Search height so the blue band covers the whole board. The tip finder takes the blob that reaches lowest (the point, not the flight) and no longer stretches it down to the yellow line. With 8+ calibration darts the any-angle model also tries a wide-angle lens bend, using the tip's row as well as its column.

Tip finder (Dec 18 rewrite, tested on rendered pictures in src/darts/sim/render.ts and src/__tests__/dartsSim.test.ts): blobs of changed pixels are grouped (pixels up to 2 apart touch), the biggest is grown with nearby pieces and with pieces lying on its line (parts of a dart that match the board behind them vanish), then the point is the thin end (the flight is the wide end); "Darts point up" only breaks ties. A dart and its shadow making a V are read as meeting at the point. Known weak spot: sharp lamp shadows (on test pictures the median error goes from 0.7 px to about 3 px).
