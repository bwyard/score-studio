import { expect, inWorld, test } from './window.ts'

const SET = { name: 'set.js', folder: '/songs', text: "bpm(99)\nkick('x*4')\n" }

const name = (text: string) => ({ name: `Song menu, ${text}` })

test('opens a song, marks what is not saved, and saves it', async ({ studio }) => {
  const { page } = studio
  await studio.choose(SET)
  await studio.pick('Open…')
  await expect(page.getByRole('button', name('set.js'))).toBeVisible()
  await expect(studio.code).toContainText('bpm(99)')
  await expect(studio.notSaved).toBeHidden()

  await studio.add('// more')
  await expect(studio.notSaved).toBeVisible()
  await page.keyboard.press('Control+s')

  await expect(page.getByRole('main').getByText('Saved set.js.')).toBeVisible()
  await expect(studio.notSaved).toBeHidden()
  expect(await inWorld(page, ({ calls }) => calls.filter(({ command }) => command === 'save_song').at(-1)?.given['text'])).toBe(`${SET.text}// more`)
})

test('takes the mark away when an edit is undone', async ({ studio }) => {
  await studio.add('// more')
  await expect(studio.notSaved).toBeVisible()
  await studio.page.keyboard.press('Control+z')
  await expect(studio.notSaved).toBeHidden()
})

test('saves as another file, and keeps working in that one', async ({ studio }) => {
  await studio.choose(SET)
  await studio.pick('Open…')
  await studio.choose({ ...SET, name: 'other.js' })
  await studio.page.keyboard.press('Control+Shift+s')
  await expect(studio.page.getByRole('button', name('other.js'))).toBeVisible()
})

test('changes nothing when somebody closes the file dialog', async ({ studio }) => {
  await studio.choose(undefined)
  await studio.add('// mine')
  await studio.pick('Save')
  await expect(studio.notSaved).toBeVisible()
  await expect(studio.code).toContainText('// mine')
})

test('keeps the song and says why when a file cannot be written', async ({ studio }) => {
  await studio.choose(SET)
  await inWorld(studio.page, world => { world.breakSaving('Could not save set.js: the disk is full. Your changes are still here.') })
  await studio.add('// mine')
  await studio.pick('Save')
  await expect(studio.page.getByRole('main').getByText('the disk is full')).toBeVisible()
  await expect(studio.page.getByRole('status')).toContainText('the disk is full')
  await expect(studio.notSaved).toBeVisible()
  await expect(studio.code).toContainText('// mine')
})

test('asks what to do with the version of another program, however often somebody saves', async ({ studio }) => {
  const { page } = studio
  const question = page.getByRole('dialog', { name: 'Another program changed set.js' })
  const places = () => inWorld(page, ({ calls }) => calls.filter(({ command }) => command === 'save_song').map(({ given }) => given['place']))
  await studio.choose(SET)
  await studio.pick('Open…')
  await studio.add('// mine')
  await inWorld(page, world => { world.changeFile() })

  await page.keyboard.press('Control+s')
  await expect(question).toBeVisible()
  await page.keyboard.press('Control+s')
  await question.getByRole('button', { name: 'Cancel' }).click()
  await page.keyboard.press('Control+s')
  await expect(question).toBeVisible()
  await expect(studio.notSaved).toBeVisible()
  expect(await places()).toEqual(['here', 'here'])

  await question.getByRole('button', { name: 'Replace the file' }).click()
  await expect(page.getByRole('main').getByText('Saved set.js.')).toBeVisible()
  expect(await places()).toEqual(['here', 'here', 'over'])
})

test('keeps both versions when somebody saves as another file', async ({ studio }) => {
  const { page } = studio
  await studio.choose(SET)
  await studio.pick('Open…')
  await studio.add('// mine')
  await inWorld(page, world => { world.changeFile() })
  await studio.choose({ ...SET, name: 'mine.js' })
  await page.keyboard.press('Control+s')
  await page.getByRole('dialog').getByRole('button', { name: 'Save as…' }).click()
  await expect(page.getByRole('button', name('mine.js'))).toBeVisible()
})

test('keeps what is typed while the file is written', async ({ studio }) => {
  const { page } = studio
  await studio.choose(SET)
  await studio.pick('Open…')
  await studio.add('// one')
  await inWorld(page, world => { world.holdSaving() })
  await page.keyboard.press('Control+s')
  await studio.add(' two')
  await expect.poll(() => inWorld(page, ({ calls }) => String(calls.filter(({ command }) => command === 'keep_work').at(-1)?.given['text']))).toContain('// one two')
  await inWorld(page, world => { world.letGo() })
  await expect.poll(() => studio.commands().then(commands => commands.at(-2))).toBe('save_song')

  await expect(studio.notSaved).toBeVisible()
  await page.reload()
  await expect(studio.code).toContainText('// one two')
})

test('keeps the last letters when the window goes at once', async ({ studio }) => {
  await studio.add('// the last letters')
  await studio.page.reload()
  await expect(studio.code).toContainText('// the last letters')
})

test('shows a song without a file as one', async ({ studio }) => {
  const { page } = studio
  await expect(page.getByText('No file yet')).toBeVisible()
  await expect(page.getByRole('button', name('new-song'))).toBeVisible()
  await studio.pick('Examples…')
  await page.getByRole('button', { name: /^02-euclidean-drums/ }).click()
  await expect(page.getByRole('button', name('02-euclidean-drums'))).toBeVisible()
  await expect(page.getByText('No file yet')).toBeVisible()
  await studio.choose(SET)
  await studio.pick('Open…')
  await expect(page.getByText('No file yet')).toBeHidden()
})

test('asks before it leaves changes behind', async ({ studio }) => {
  const { page } = studio
  const question = page.getByRole('dialog', { name: 'Save your changes to new-song?' })
  await studio.add('// mine')

  await page.keyboard.press('Control+n')
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(studio.code).toContainText('// mine')

  await page.keyboard.press('Control+n')
  await question.getByRole('button', { name: "Don't save" }).click()
  await expect(studio.code).not.toContainText('// mine')
  await expect(studio.notSaved).toBeHidden()
})

test('saves first when that is the answer, and then goes on', async ({ studio }) => {
  const { page } = studio
  await studio.choose(SET)
  await studio.add('// mine')
  await studio.pick('Examples…')
  await page.getByRole('button', { name: /^02-euclidean-drums/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', name('02-euclidean-drums'))).toBeVisible()
  expect(await studio.commands()).toContain('save_song')
})

test('brings unsaved work back after a crash', async ({ studio }) => {
  const { page } = studio
  await studio.add('// not saved anywhere')
  await expect.poll(() => studio.commands()).toContain('keep_work')

  await page.reload()

  await expect(studio.code).toContainText('// not saved anywhere')
  await expect(studio.notSaved).toBeVisible()
  await expect(page.getByRole('main').getByText('Your unsaved changes to new-song are back.')).toBeVisible()
})

test('opens and plays every example', async ({ studio }) => {
  const { page } = studio
  await page.keyboard.press('Control+Period')
  await studio.pick('Examples…')
  const names = await page.getByRole('dialog').getByRole('listitem').locator('span:first-child').allTextContents()
  expect(names).toHaveLength(10)
  await page.keyboard.press('Escape')
  for (const example of names) {
    await studio.pick('Examples…')
    await page.getByRole('dialog').getByText(example, { exact: true }).click()
    await expect(page.getByRole('button', name(example))).toBeVisible()
    await studio.play()
    await studio.nextBar()
    await expect(studio.tracks).toBeVisible()
    await expect(studio.problem).toBeHidden()
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(studio.status).toHaveText('Stopped')
  }
})

test('goes on playing while another song is opened, and plays that one from the next bar', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await studio.choose(SET)
  await studio.pick('Open…')
  await expect(studio.code).toContainText('bpm(99)')
  await expect(studio.status).toHaveText('Playing')
  await expect(studio.page.getByRole('button', { name: 'Mute kick' })).toBeHidden()

  await studio.run()
  await studio.expectWaiting()
  await studio.nextBar()
  await studio.shows('BPM', 99)
  await expect(studio.page.getByRole('button', { name: 'Mute kick' })).toBeVisible()
})

test('stays quick with a song of a megabyte', async ({ studio }) => {
  await studio.choose({ ...SET, text: `bpm(99)\nkick('x*4')\n${'// a long story about this song\n'.repeat(32_000)}` })
  await studio.pick('Open…')
  await studio.play()
  await studio.nextBar()
  await studio.page.keyboard.press('Tab')
  await studio.code.focus()
  await studio.page.keyboard.press('Control+Home')
  await studio.page.keyboard.type('// typed ')
  await expect(studio.code).toContainText('// typed bpm(99)')
})
