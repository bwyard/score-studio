import { readRoomMessage } from '@score/studio'
import type { Asked, ShowEvent } from '@score/studio'
import { READY } from './orders.js'
import type { Order } from './orders.js'

/** The workers that songs run in, each with a number. */
export type Rooms = {
  /** Ask a room, and count it as lost when it does not answer within so many milliseconds. A new number is a new room. */
  readonly ask: (room: number, asked: Asked, within: number) => void
  readonly dismiss: (room: number) => void
  readonly close: () => void
}

export type RoomEvent = Extract<ShowEvent, { readonly type: 'answered' | 'lost' }>

/** A worker. It gets its number when it is needed. */
type Cell = {
  readonly key: number
  readonly port: MessagePort
  readonly started: Promise<void>
  room?: number
  readonly timers: Map<number, ReturnType<typeof setTimeout>>
}

/** Milliseconds for a worker to start, on a slow computer that is busy. */
const TIME_TO_START = 10_000

const wait = (milliseconds: number): Promise<void> => new Promise(done => { setTimeout(done, milliseconds) })

/**
 * Look after the workers that songs run in.
 *
 * One more than needed is always ready, because starting one takes longer than an edit should.
 *
 * BOUNDARY — it starts and stops workers, in a page that has no address and so none of our rights.
 *
 * @param frame - The frame with that page, before it loads.
 * @param tell - Takes what the rooms answer.
 * @returns The rooms.
 */
export const createRooms = (frame: HTMLIFrameElement, tell: (event: RoomEvent) => void): Rooms => {
  const state = { keys: 0 }
  const cells = new Map<number, Cell>()

  const ready = new Promise<void>(done => {
    const listen = ({ source, data }: MessageEvent): void => {
      if (source !== frame.contentWindow || data !== READY) return
      removeEventListener('message', listen)
      done()
    }
    addEventListener('message', listen)
  })
  const order = (what: Order, ...ports: ReadonlyArray<MessagePort>): void => {
    void ready.then(() => { frame.contentWindow?.postMessage(what, '*', [...ports]) })
  }

  const hear = (cell: Cell, data: unknown, onstart: () => void): void => {
    const message = readRoomMessage(data)
    if (message === undefined) return
    if (message.type === 'ready') {
      onstart()
      return
    }
    clearTimeout(cell.timers.get(message.request))
    cell.timers.delete(message.request)
    if (cell.room !== undefined) tell({ type: 'answered', room: cell.room, answer: message })
  }

  const openCell = (): Cell => {
    const { port1, port2 } = new MessageChannel()
    const key = state.keys++
    const { promise, resolve } = Promise.withResolvers<undefined>()
    const cell: Cell = { key, port: port1, started: promise, timers: new Map() }
    port1.onmessage = ({ data }) => { hear(cell, data, () => { resolve(undefined) }) }
    order({ type: 'open', key }, port2)
    return cell
  }

  const spare = { cell: openCell() }

  const cellOf = (room: number): Cell => {
    const known = cells.get(room)
    if (known !== undefined) return known
    const { cell } = spare
    cell.room = room
    cells.set(room, cell)
    spare.cell = openCell()
    return cell
  }

  const end = ({ key, port, timers }: Cell): void => {
    timers.forEach(clearTimeout)
    port.close()
    order({ type: 'close', key })
  }

  return {
    ask: (room, asked, within) => {
      const cell = cellOf(room)
      cell.port.postMessage(asked)
      void Promise.race([cell.started, wait(TIME_TO_START)]).then(() => {
        if (cells.get(room) !== cell) return
        cell.timers.set(asked.request, setTimeout(() => { tell({ type: 'lost', room, request: asked.request }) }, within))
      })
    },
    dismiss: room => {
      const cell = cells.get(room)
      if (cell === undefined) return
      cells.delete(room)
      end(cell)
    },
    close: () => {
      const all = [...cells.values(), spare.cell]
      cells.clear()
      all.forEach(end)
    },
  }
}
