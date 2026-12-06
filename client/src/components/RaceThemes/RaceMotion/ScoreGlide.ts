import { hermite, hermiteSlope } from "./Hermite"

export interface ScoreGlideOptions {
    /** Shortest time (s) a glide towards new points takes, while there is enough time left in the round */
    minGlide: number
    /** Longest time (s) a glide towards new points takes */
    maxGlide: number
    /** Glide time as a multiple of the typical time between score updates: above 1 keeps the vehicle moving between updates */
    rhythmFactor: number
    /** Assumed time (s) between score updates before any have been observed */
    initialInterval: number
    /** Weight of the newest interval in the running average of time between score updates */
    rhythmSmoothing: number
    /** Score updates closer together than this (s) count as one burst, and don't speed up the rhythm */
    burstWindow: number
    /** Longest interval (s) between score updates taken into account for the rhythm */
    maxInterval: number
    /** The vehicle arrives at its score this many seconds before the round ends, so the final position is visible */
    endMargin: number
    /** Shortest glide (s) near the end of the round, for points that arrive after the end margin started */
    minFinalGlide: number
    /** Highest average speed (points per second) of a glide; Infinity for no limit. Does not apply near the end of the round */
    maxSpeed: number
}

// Tuned on simulated team games (3 to 60 players answering every 20 to 60 seconds): with a glide time of
// 3x the scoring rhythm, teams of 15+ players keep moving about 90% of the time, while the vehicle stays
// within about 5 seconds' worth of scoring behind the actual score
export const DEFAULT_SCORE_GLIDE_OPTIONS: ScoreGlideOptions = {
    minGlide: 3,
    maxGlide: 10,
    rhythmFactor: 3,
    initialInterval: 1.5,
    rhythmSmoothing: 0.3,
    burstWindow: 0.25,
    maxInterval: 20,
    endMargin: 1,
    minFinalGlide: 0.3,
    maxSpeed: Infinity,
}

/**
 * A single smooth movement: from a position with a starting speed, to a target where it comes to rest.
 */
interface Glide {
    start: number       // time (s) the glide starts
    duration: number    // time (s) the glide takes; 0 means already at the target
    from: number        // score at the start
    speed: number       // speed (points per second) at the start
    to: number          // score at the end, where the vehicle comes to rest
}

/**
 * Turns the score of the playing team, which increases in sudden steps at random moments, into smooth movement.
 *
 * Every time the score increases, a new glide is planned from wherever the vehicle is at that moment, keeping its
 * current speed, to the new score, where it comes to rest. This gives the following behaviour:
 *  - Stacking: points arriving while the vehicle is still moving add to the remaining distance and are covered in a
 *    similar time, so the vehicle speeds up smoothly instead of jumping, without ever losing its momentum.
 *  - Rhythm: the glide time follows the typical time between score updates of the team. A team that scores every few
 *    seconds keeps its vehicle moving all the time, while a team scoring in rapid succession stays close to its score.
 *  - Slowing down: when no new points arrive, the vehicle eases to a stop exactly at the team's score.
 *  - End of the round: no glide ends later than the end of the round (minus a small margin), so the vehicle always
 *    ends the race on the team's actual score.
 *  - The vehicle never moves backwards and never passes the team's actual score.
 *
 * All times are in seconds, from a monotonic source.
 */
export class ScoreGlide {
    private readonly options: ScoreGlideOptions
    private glide: Glide = { start: 0, duration: 0, from: 0, speed: 0, to: 0 }
    private interval: number            // running average of the time between score updates
    private lastUpdate: number | null = null
    private roundEnd = Infinity

    constructor(options: Partial<ScoreGlideOptions> = {}) {
        this.options = { ...DEFAULT_SCORE_GLIDE_OPTIONS, ...options }
        this.interval = this.options.initialInterval
    }

    /** The score the vehicle is moving to, which is the actual score of the team */
    get target(): number {
        return this.glide.to
    }

    /** Moment the vehicle will have arrived at its target */
    get arrivalTime(): number {
        return this.glide.start + this.glide.duration
    }

    /** Running average of the time between score updates (s) */
    get rhythm(): number {
        return this.interval
    }

    /** Displayed score at the given moment */
    positionAt(now: number): number {
        const { start, duration, from, speed, to } = this.glide
        if (now >= start + duration) return to
        if (now <= start) return from
        const s = (now - start) / duration
        // Clamp to guard against floating point error, so the vehicle never steps backwards or past the score
        return Math.min(Math.max(hermite(from, speed * duration, to, 0, s), from), to)
    }

    /** Speed of the vehicle (points per second) at the given moment */
    speedAt(now: number): number {
        const { start, duration, from, speed, to } = this.glide
        if (now >= start + duration) return 0
        if (now <= start) return speed
        const s = (now - start) / duration
        return hermiteSlope(from, speed * duration, to, 0, s) / duration
    }

    /**
     * Places the vehicle at a score immediately, without moving there.
     * Used for the initial score, e.g. when joining a race in progress.
     */
    jumpTo(score: number, now: number) {
        this.glide = { start: now, duration: 0, from: score, speed: 0, to: score }
    }

    /**
     * Informs the glide of the team's latest score.
     */
    setTarget(score: number, now: number) {
        if (!Number.isFinite(score) || score === this.glide.to) return

        // Scores only decrease when they are reset, in which case there is nothing sensible to animate
        if (score < this.glide.to) {
            this.jumpTo(score, now)
            return
        }

        this.observeUpdate(now)
        this.planGlide(score, now)
    }

    /**
     * Informs the glide of when the round ends (Infinity if unknown). If the current glide would finish too late,
     * it is replanned to finish in time.
     */
    setRoundEnd(roundEnd: number, now: number) {
        this.roundEnd = roundEnd
        if (this.arrivalTime > this.latestArrival(now)) this.planGlide(this.glide.to, now)
    }

    /**
     * Sets the highest average speed (points per second) of a glide; Infinity for no limit.
     */
    setMaxSpeed(maxSpeed: number) {
        this.options.maxSpeed = maxSpeed > 0 ? maxSpeed : Infinity
    }

    /**
     * Plans a new glide from the current position and speed of the vehicle to the given score.
     */
    private planGlide(score: number, now: number) {
        const from = this.positionAt(now)
        const speed = this.speedAt(now)
        const distance = score - from

        if (distance <= 0) {
            this.jumpTo(score, now)
            return
        }

        this.glide = { start: now, duration: this.chooseDuration(distance, speed, now), from, speed, to: score }
    }

    /**
     * Picks how long the glide over the given distance takes:
     * as long as the team's scoring rhythm suggests, but not faster than the speed limit allows,
     * and in any case short enough to never overshoot the target and to arrive before the round ends.
     */
    private chooseDuration(distance: number, speed: number, now: number) {
        const { minGlide, maxGlide, rhythmFactor, maxSpeed } = this.options

        const preferred = Math.min(Math.max(rhythmFactor * this.interval, minGlide), maxGlide)
        const speedLimited = Math.max(preferred, distance / maxSpeed)

        // A cubic glide from speed v over distance d in time T stays monotone as long as v * T <= 3 * d
        const noOvershoot = speed > 0 ? (3 * distance) / speed : Infinity
        const beforeEnd = this.latestArrival(now) - now

        return Math.max(Math.min(speedLimited, noOvershoot, beforeEnd), 0)
    }

    /**
     * Latest moment a glide planned now may end: the end margin before the end of the round, or, for points
     * arriving at the very end, a very short glide that still ends with the round.
     */
    private latestArrival(now: number) {
        const { endMargin, minFinalGlide } = this.options
        return Math.max(this.roundEnd - endMargin, Math.min(now + minFinalGlide, this.roundEnd))
    }

    /**
     * Updates the running average of the time between score updates.
     */
    private observeUpdate(now: number) {
        const { rhythmSmoothing, burstWindow, maxInterval } = this.options

        if (this.lastUpdate === null) {
            this.lastUpdate = now
            return
        }

        const sinceLast = now - this.lastUpdate
        if (sinceLast < burstWindow) return // part of the same burst of updates

        this.interval += rhythmSmoothing * (Math.min(sinceLast, maxInterval) - this.interval)
        this.lastUpdate = now
    }
}
