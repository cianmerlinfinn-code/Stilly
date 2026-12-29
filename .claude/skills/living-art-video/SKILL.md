---
name: living-art-video
description: Use when the owner wants a photo, album cover, poster, banknote or other flat artwork brought to life as a music or lyric video - parts of the picture moving, a face lip syncing, lyrics told in the picture's own lettering. Holds the house style and the method, so the next one gets there quicker.
---

# Living art videos

Flat art becomes a living scene. The picture stays the picture; only what is already in it comes alive.

## House style (learned from the owner's own reactions)
- **Keep as much as possible.** Nothing gets added that is not already in the art. An overlaid object (a drawn pen) was thrown out at once.
- **The roughness is the beauty.** Creases, stains, tears and the table behind stay exactly as photographed, and stay still. Only the ink moves.
- **Everything moves separately, each at its own pace**, in different directions. That matrix of small motions is what makes it hypnotic. One shared wobble looks cheap.
- **Lyrics are told by the art's own lettering.** Draw a full alphabet in the hand of the biggest lettering in the picture, rugged and worn, and let one existing line of text become the lyrics. Leave the lines around it, and the script behind it, in place.
- **Name and title hide in plain sight**, reworked into something already there (a signature, a small label), same pen, same spot, same size.
- **Lyrics stay thick, always.** One weight and one size from first line to last; never squeeze a long line thinner, split it. Start every line at the far left, over blank paper, where it reads best.
- **The main ornament oscillates, it does not dance.** It stays in place behind the script: slow waves run through its own lines and each ring rocks at its own pace, in a different rhythm from the words. Swaying or kicking the whole thing on the beat was tried and was too much.
- **Use the intro.** Song title first, at the top of the blank space, then "album title, album by", then a big loose signature, no date. They burn into the paper like wet ink sinking in, finishing just before the first sung word. Take the hand from any real pen writing already on the piece: rough, joined up, big capitals. Check every word can be read.
- **Faces stay subtle.** Small mouth. Relaxed, uneven blinking. A slight sway and glance. Still when nobody is singing.
- **Steady frame.** Show the whole piece. No zooms, no cuts, no filters. Jet black behind the piece, cropped in tight with its real edges showing, was the owner's own pick over the table it was photographed on. Offer a full-screen cut too, where the piece fills the frame: warp it gently along its own edges so nothing is cropped and only its tears show the table.
- Offer three versions that differ in one clear way each, and say which is which in a line.

## Method
1. **Split paper from ink.** Paper plate `P` (inpaint the ink out, keep the creases) and ink density `D = -log(photo / P)`. Any frame is `P * exp(-moved D)`, so the paper cannot swim.
2. **Split the ink again** by colour ratio and region, so each script, knot, heading and number is its own layer. Fill what was hidden behind anything that will move away by carrying in neighbouring rows of the same script.
3. **Give every piece its own orbit.** Label connected pieces; each gets its own size, speed and phase of drift, tilt and ink strength.
   - Lift the main ornament off as its own clean layer: trace its lines by hand, snap them to the ink, hand its shading over from the paper, and let it give way wherever a letter crosses it, so it sits behind the script. Colour splitting alone drags bits of script along with it.
   - Rings and spirals turn by themselves. Keep the turning disc inside the ring, or its edge gets nicked.
   - Columns of script roll sideways on belts: neighbours in opposite directions, wrapping inside their own ends.
   - Cloth and hair: keep the soft shading still and move only the fine engraved lines, along the strands for hair and across the folds for cloth, using two crossfaded copies.
4. **Lip sync from the vocal stem**, never the full mix. Transcribe with two speech models, line both up to one agreed lyric (`scripts/align.py`), then test the word starts against the sound: the match should peak at zero offset. Turn words into mouth shapes with a pronouncing dictionary, scale by vocal loudness, and close fully on m, b and p.
5. **Alphabet** (`scripts/alphabet.py`): sweep a flat nib along simple strokes, then roughen the edges and add the engraved lines. Change nib, widths and strokes to suit the art in hand.
6. **Fast vocals:** about 20 letters per card on one line, broken at commas, each word landing with the voice.
   Hold the last word of every line about 0.4 seconds before the next line comes in; bring words in a touch early to make room. Measure this for every line, because stills miss it. Never strand one word or a joining word at a break.
   Get the owner to confirm unsure words before the long render; dialect and Irish words are the ones speech models miss.

## Checks before sending
- Compare frame zero with the original photo.
- Look at close-ups of the mouth on open, round and closed sounds, and of a blink half way.
- Measure the change between frames region by region: still paper should show only grain, with no single-frame jumps.
- Watch for clipped letters at layer edges.
- Count the pieces before joining them. Four renders at once is the limit; more runs out of memory and pieces go missing without any warning.
- Look at the last ten seconds. Letters returning to their old place can end up printed twice.
- Check length, sound and sync on the finished file, not only on stills.
- List any lyric the speech models disagreed on, and ask about those together.

## Working order
Send a still early, because reactions to a still steer everything. Do the long renders in ten-second pieces side by side. Nothing gets posted without a yes. Keep songs, stems, photos and names out of public repositories.
When the owner picks a favourite, add what won and why to the house style above.
