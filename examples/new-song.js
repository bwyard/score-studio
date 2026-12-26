// new-song.js: a song to start from
//
// In Score Studio, press Play. Then change something and press Run.
// You hear it from the next bar.
//
// On the command line, make a copy, play it, and save your changes to hear them:
//   cp examples/new-song.js my-song.js
//   pnpm play my-song.js
//
// Every line is a track. Put // in front of one to stop it.
// A mistake does not stop the music. The old version plays on, and the mistake is explained.
//
// Things to try, one at a time:
//   kick('x*3 x*2')                    another rhythm
//   snare('~ x ~ x').every(4, fast(2))  a fill in one bar of four
//   hat('x*16').degrade(.3).swing(.2)  looser
//   line.oct(1)                        the same notes, higher. Also line.rev() and line.slow(2)
//
// docs/commands.md has every command.

bpm(128)

kick('x*4').vol(.85)
snare('~ x ~ x').vol(.6)
hat('x*8').vol(.25)

line = synth('a2 [a2 ~ g2 ~] [a2 ~] e2').vol(.25).cut(800)
