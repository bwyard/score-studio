// Lorenz attractor — chaotic 3D dynamical system
// Uses RK4 integration for numerical accuracy
// Classic parameters: sigma=10, rho=28, beta=8/3 produce the iconic butterfly shape

/**
 * State vector for the Lorenz attractor.
 */
export type LorenzState = {
  /** Its place from left to right. It stays within about 20 of the middle. */
  x: number
  /** Its place from front to back. It stays within about 30 of the middle. */
  y: number
  /** Its height, which goes up to about 50. */
  z: number
}

/**
 * Parameters for the Lorenz system.
 *
 * - `sigma` controls the Prandtl number (fluid viscosity ratio)
 * - `rho` controls the Rayleigh number (temperature difference)
 * - `beta` is a geometric factor
 */
export type LorenzParams = {
  /**
   * How quickly it turns. 0 or more.
   *
   * @defaultValue 10
   */
  readonly sigma?: number
  /**
   * How wild it is. Below 24.7 it settles in one place. 0 or more.
   *
   * @defaultValue 28
   */
  readonly rho?: number
  /**
   * How flat its loops are. 0 or more.
   *
   * @defaultValue 8 / 3
   */
  readonly beta?: number
}

type Lorenz = Required<LorenzParams>

/**
 * One step of the Lorenz attractor, with fourth-order Runge-Kutta. The same state and step always give the same next one.
 *
 * @param state - Where it is. `x`: its place from left to right, within about 20 of the middle. `y`: its place from front to back, within about 30. `z`: its height, up to about 50.
 * @param dt - How much time passes. Steps longer than about `0.03` fly apart.
 * @param params - Its constants. Each has a default.
 * @returns Where it is after `dt`.
 *
 * @example
 * ```ts
 * lorenzStep({ x: 0, y: 0, z: 1 }, 0).z // → 1
 * ```
 */
export const lorenzStep = (state: LorenzState, dt: number, params: LorenzParams = {}): LorenzState => {
  const { sigma = 10, rho = 28, beta = 8 / 3 } = params
  const constants = { sigma, rho, beta }
  const k1 = slope(state, constants)
  const k2 = slope(towards(state, k1, dt / 2), constants)
  const k3 = slope(towards(state, k2, dt / 2), constants)
  const k4 = slope(towards(state, k3, dt), constants)
  return {
    x: state.x + (k1.x + 2 * k2.x + 2 * k3.x + k4.x) * dt / 6,
    y: state.y + (k1.y + 2 * k2.y + 2 * k3.y + k4.y) * dt / 6,
    z: state.z + (k1.z + 2 * k2.z + 2 * k3.z + k4.z) * dt / 6,
  }
}

const slope = ({ x, y, z }: LorenzState, { sigma, rho, beta }: Lorenz): LorenzState =>
  ({ x: sigma * (y - x), y: x * (rho - z) - y, z: x * y - beta * z })

const towards = (from: LorenzState, by: LorenzState, dt: number): LorenzState =>
  ({ x: from.x + by.x * dt, y: from.y + by.y * dt, z: from.z + by.z * dt })

/**
 * Create a Lorenz attractor simulation using RK4 integration.
 *
 * The Lorenz system is a set of three coupled ODEs:
 * - `dx/dt = sigma * (y - x)`
 * - `dy/dt = x * (rho - z) - y`
 * - `dz/dt = x * y - beta * z`
 *
 * With classic parameters (sigma=10, rho=28, beta=8/3) this system exhibits
 * chaotic behaviour — extreme sensitivity to initial conditions — making it
 * useful as a source of complex, non-repeating modulation signals.
 *
 * @param params - Its constants. Each has a default.
 * @returns An object with `next(dt?)`, `reset()`, and a `state` getter.
 *
 * @example
 * ```ts
 * const lorenz = createLorenz()
 * const s0 = lorenz.state     // { x: 0.1, y: 0, z: 0 }
 * const s1 = lorenz.next()    // one RK4 step forward (dt=0.01)
 * const s2 = lorenz.next(0.005) // half-size step for finer detail
 * lorenz.reset()              // back to initial state
 * ```
 */
export const createLorenz = (params?: LorenzParams) => {
  const sigma = params?.sigma ?? 10
  const rho = params?.rho ?? 28
  const beta = params?.beta ?? 8 / 3

  const initial: LorenzState = { x: 0.1, y: 0, z: 0 }

  // Hardware-boundary exception: stateful generator — const binding, property mutation only.
  // Named `sim` to avoid clash with the public `state` getter below.
  const sim: { current: LorenzState } = { current: { ...initial } }

  return {
    /**
     * Advance the simulation one RK4 step and return the new state.
     *
     * @param dt - Time step size. Default `0.01`.
     * @returns New `LorenzState` after advancing by `dt`.
     */
    next(dt = 0.01): LorenzState {
      sim.current = lorenzStep(sim.current, dt, { sigma, rho, beta })
      return { ...sim.current }
    },

    /**
     * Reset the simulation to the initial state.
     */
    reset(): void {
      sim.current = { ...initial }
    },

    /**
     * The current state of the Lorenz system.
     */
    get state(): LorenzState {
      return { ...sim.current }
    },
  }
}
