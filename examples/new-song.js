// A song to start from

bpm(128)

kick('x*4').vol(.85)
snare('~ x ~ x').vol(.6)
hat('x*8').vol(.25)

line = synth('a2 [a2 ~ g2 ~] [a2 ~] e2').vol(.25).cut(800)

// Every line is a track. Change one while it plays and press Run: you hear it from the next bar.
// Put // in front of a line to stop it. A mistake does not stop the music.
//
// Things to try, one at a time:
//   kick('x*3 x*2')                     another rhythm
//   snare('~ x ~ x').every(4, fast(2))  a fill in one bar of four
//   hat('x*16').degrade(.3).swing(.2)   looser
//   line.oct(1)                         the same notes, higher. Also line.rev() and line.slow(2)
