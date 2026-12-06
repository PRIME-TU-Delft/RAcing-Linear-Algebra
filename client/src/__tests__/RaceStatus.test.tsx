import React from "react"
import { act, render, screen, within } from "@testing-library/react"
import { TimeContext } from "../contexts/TimeContext"
import { RaceDataContext } from "../contexts/RaceDataContext"
import { ScoreContext } from "../contexts/ScoreContext"
import { RacePathContext } from "../contexts/RacePathContext"
import { initializeFrontendGhostObjects } from "../components/RaceThemes/Ghosts/GhostService"

// framer-motion captures requestAnimationFrame when it is first loaded, so the fake timers have to be installed
// before the race components are loaded, for animation frames to follow the fake clock
jest.useFakeTimers()
const RaceStatus: typeof import("../components/RaceThemes/RaceStatus/RaceStatus").default =
    require("../components/RaceThemes/RaceStatus/RaceStatus").default

const ROUND_DURATION = 60
const LAP_POINTS = 200

const ghostTeams = initializeFrontendGhostObjects([
    {
        teamName: "Fast",
        study: "CSE",
        accuracy: 90,
        checkpoints: [],
        timeScores: [{ timePoint: 20, score: 60 }, { timePoint: 40, score: 140 }, { timePoint: 55, score: 180 }],
    },
    {
        teamName: "Slow",
        study: "AE",
        accuracy: 50,
        checkpoints: [],
        timeScores: [{ timePoint: 30, score: 10 }, { timePoint: 50, score: 30 }],
    },
])

function Race(props: { remaining: number, score: number }) {
    return (
        <TimeContext.Provider value={props.remaining}>
            <RaceDataContext.Provider value={{
                theme: "Train",
                ghostTeams,
                checkpoints: [],
                selectedMap: { backgroundColor: "", decorations: [], path: [] },
            }}>
                <ScoreContext.Provider value={{ currentPoints: props.score, totalPoints: LAP_POINTS, teamAveragePoints: 0, currentAccuracy: 100 }}>
                    <RacePathContext.Provider value={{ svgPath: "M0 0 L1000 0", pathLength: 0, components: [] }}>
                        <RaceStatus keepClosed={false} roundDuration={ROUND_DURATION} />
                    </RacePathContext.Provider>
                </ScoreContext.Provider>
            </RaceDataContext.Provider>
        </TimeContext.Provider>
    )
}

/**
 * Plays the race like the game does: the timer counts down whole seconds, the score changes when the server says so.
 */
function startRace() {
    let elapsedMs = 0
    let score = 0
    const remaining = () => ROUND_DURATION - Math.floor(elapsedMs / 1000)
    const view = render(<Race remaining={remaining()} score={score} />)
    const update = () => view.rerender(<Race remaining={remaining()} score={score} />)

    return {
        /** Lets time pass in animation frames, with a timer tick at every whole second */
        wait(seconds: number) {
            let left = Math.round(seconds * 1000)
            while (left > 0) {
                const step = Math.min(left, 1000 - (elapsedMs % 1000))
                act(() => { jest.advanceTimersByTime(step) })
                left -= step
                elapsedMs += step
                if (elapsedMs % 1000 === 0) act(update)
            }
        },
        setScore(newScore: number) {
            score = newScore
            act(update)
        },
    }
}

const offsetOf = (testId: string) => parseFloat(screen.getByTestId(testId).style.offsetDistance)
const mainPositionText = () => within(screen.getByTestId("main-vehicle")).getByText(/^\d+(st|nd|rd|th)$/).textContent

describe("Race status", () => {
    afterAll(() => {
        jest.useRealTimers()
    })

    test("ghosts move all the time towards their next time score, instead of jumping at the time point", () => {
        const race = startRace()
        expect(offsetOf("ghost0")).toBe(0)

        // It leaves the start right away, at the speed of its first stretch (60 of 200 points by 20 s: 1.5% per second)
        race.wait(1)
        expect(offsetOf("ghost0")).toBeGreaterThan(0.8 * 1.5)

        race.wait(1.5)
        const offsets: number[] = [offsetOf("ghost0")]
        for (let i = 1; i < 8; i++) {
            race.wait(2.5)
            offsets.push(offsetOf("ghost0"))
        }

        // Before its first time point (20 s) the ghost is already on its way
        expect(offsets[0]).toBeGreaterThan(0)
        // and it keeps moving forward
        offsets.slice(1).forEach((offset, i) => expect(offset).toBeGreaterThan(offsets[i]))
        // reaching its time score at the time point (60 of 200 points at 20 s), give or take the gradual speed change
        // from 3 to 4 points per second there (at most a quarter of a second's worth: 0.25 points)
        expect(Math.abs(offsets[7] - 30)).toBeLessThanOrEqual((0.25 / LAP_POINTS) * 100)
    })

    test("the playing team glides to its new score instead of jumping", () => {
        const race = startRace()
        race.wait(5)
        race.setScore(40)
        expect(offsetOf("main-vehicle")).toBe(0)

        race.wait(1)
        const partWay = offsetOf("main-vehicle")
        expect(partWay).toBeGreaterThan(0)
        expect(partWay).toBeLessThan(20)

        race.wait(5)
        expect(offsetOf("main-vehicle")).toBe(20)  // 40 of 200 points
    })

    test("race positions follow where the teams are shown on the track", () => {
        const race = startRace()
        expect(mainPositionText()).toBe("1st")

        race.wait(10)   // the ghosts have moved, the playing team has not
        expect(mainPositionText()).toBe("3rd")

        race.setScore(100)
        expect(mainPositionText()).toBe("3rd")  // the points have not been covered on the track yet

        race.wait(6)
        expect(mainPositionText()).toBe("1st")
    })

    test("the playing team ends the round on its actual score", () => {
        const race = startRace()
        race.wait(30)
        race.setScore(70)
        race.wait(28.5)
        race.setScore(150)  // points scored 1.5 s before the end
        race.wait(0.5)      // 1 s before the end
        expect(offsetOf("main-vehicle")).toBe(75)
        race.wait(1)
        expect(offsetOf("main-vehicle")).toBe(75)
    })
})
