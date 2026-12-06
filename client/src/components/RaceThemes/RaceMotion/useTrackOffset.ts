import { MotionValue, useAnimationFrame, useMotionTemplate, useMotionValue } from "framer-motion"
import { useRef } from "react"
import { nowSeconds } from "./RaceClock"
import { trackOffsetPercent } from "./Standings"

/**
 * Score of a vehicle as a function of time (s, see nowSeconds).
 */
export type ScoreAtTime = (now: number) => number

/**
 * Moves a vehicle along the race path every animation frame, following its score over time.
 * Updates go straight to the element's style, without re-rendering React components.
 * @param scoreAt score of the vehicle at a given moment
 * @param lapPoints number of points in one lap of the race
 * @returns CSS offset-distance to use in the style of the vehicle
 */
export function useTrackOffset(scoreAt: ScoreAtTime, lapPoints: number): MotionValue<string> {
    const latest = useRef({ scoreAt, lapPoints })
    latest.current = { scoreAt, lapPoints }

    const percent = useMotionValue(trackOffsetPercent(scoreAt(nowSeconds()), lapPoints))

    useAnimationFrame(() => {
        percent.set(trackOffsetPercent(latest.current.scoreAt(nowSeconds()), latest.current.lapPoints))
    })

    return useMotionTemplate`${percent}%`
}
