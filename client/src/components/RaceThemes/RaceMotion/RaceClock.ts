/**
 * Current time in seconds from a monotonic source, used as "now" by the race motion modules.
 */
export function nowSeconds(): number {
    return performance.now() / 1000
}

/**
 * Continuous race clock.
 *
 * The game timer only reports whole remaining seconds, which is too coarse to drive smooth motion.
 * This clock anchors itself on every whole-second tick of the timer and advances continuously from it,
 * but never more than one second past the last tick, so it can not run ahead of the timer.
 * It never goes backwards within a round.
 *
 * All times are in seconds. "now" values must come from a monotonic source (see nowSeconds).
 */
export class RaceClock {
    private roundDuration = 0
    private anchorElapsed = 0   // elapsed race time at the last tick
    private anchorNow = 0       // wall-clock time of the last tick
    private state: "waiting" | "running" | "ended" = "waiting"

    /**
     * Syncs the clock with the game timer. Call it whenever the timer's remaining seconds change.
     * @param remainingSeconds whole seconds remaining in the round, as reported by the timer
     * @param roundDuration total duration of the round in seconds
     * @param now current time in seconds
     */
    sync(remainingSeconds: number, roundDuration: number, now: number) {
        if (!(roundDuration > 0)) return  // round not configured yet

        if (roundDuration !== this.roundDuration) {
            // A different round: start over
            this.roundDuration = roundDuration
            this.anchorElapsed = 0
            this.anchorNow = now
            this.state = "waiting"
        }

        if (remainingSeconds > 0) {
            const timerElapsed = Math.min(Math.max(roundDuration - remainingSeconds, 0), roundDuration)
            // Never move backwards, even if the timer is restarted with more remaining time
            this.anchorElapsed = Math.max(timerElapsed, this.elapsedAt(now))
            this.anchorNow = now
            this.state = "running"
        } else if (this.state === "running") {
            // The timer ran out
            this.anchorElapsed = roundDuration
            this.anchorNow = now
            this.state = "ended"
        }
        // A timer at 0 that never ran means the round has not started yet: stay at the start
    }

    /**
     * Elapsed race time in seconds at the given moment.
     */
    elapsedAt(now: number): number {
        if (this.state !== "running") return this.anchorElapsed
        const sinceTick = Math.min(Math.max(now - this.anchorNow, 0), 1)
        return Math.min(this.anchorElapsed + sinceTick, this.roundDuration)
    }

    /**
     * Moment (in the same time base as "now") at which the round ends.
     * Infinity while the round has not started.
     */
    roundEnd(): number {
        switch (this.state) {
            case "running":
                return this.anchorNow + (this.roundDuration - this.anchorElapsed)
            case "ended":
                return this.anchorNow
            default:
                return Infinity
        }
    }
}
