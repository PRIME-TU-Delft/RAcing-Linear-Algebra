import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import "./RaceStatus.css"
import { RaceDataContext } from "../../../contexts/RaceDataContext";
import { ScoreContext } from "../../../contexts/ScoreContext";
import { Checkpoint } from "../SharedUtils";
import Ghosts from "../Ghosts/Ghosts";
import { RacePathContext } from "../../../contexts/RacePathContext";
import MainVehicle from "./MainVehicle/MainVehicle";
import { TimeContext } from "../../../contexts/TimeContext";
import { RaceClock, nowSeconds } from "../RaceMotion/RaceClock";
import { ScoreGlide } from "../RaceMotion/ScoreGlide";
import { GhostTrajectory, createGhostTrajectory } from "../RaceMotion/GhostTrajectory";
import { RaceStandings, computeStandings, sameStandings } from "../RaceMotion/Standings";

interface Props {
    keepClosed: boolean
    roundDuration: number
    onCheckpointPassed?: (checkpoint: Checkpoint) => void
}

const STANDINGS_UPDATE_INTERVAL_MS = 250   // how often race positions and laps are recomputed from the displayed scores
const MAX_LAPS_PER_SECOND = 0.25            // speed limit of the playing team's vehicle for large score jumps

function RaceStatus(props: Props) {
    const raceData = useContext(RaceDataContext)
    const scores = useContext(ScoreContext)
    const racePath = useContext(RacePathContext)
    const remainingTime = useContext(TimeContext)

    // The race motion model: everything displayed on the track is a function of time derived from these
    const [clock] = useState(() => new RaceClock())   // continuous elapsed race time, for the ghosts
    const [glide] = useState(() => {                  // smooth movement of the playing team towards its score
        const scoreGlide = new ScoreGlide()
        scoreGlide.jumpTo(scores.currentPoints, nowSeconds())   // joining mid-race shows the current score right away
        return scoreGlide
    })
    const ghostTrajectories = useMemo(() => {
        const trajectories = new Map<number, GhostTrajectory>()
        raceData.ghostTeams.forEach(ghost => trajectories.set(ghost.key, createGhostTrajectory(ghost.timeScores)))
        return trajectories
    }, [raceData.ghostTeams])

    const mainScoreAt = useCallback((now: number) => glide.positionAt(now), [glide])
    const ghostScoreAt = useCallback(
        (ghostKey: number, now: number) => ghostTrajectories.get(ghostKey)?.scoreAt(clock.elapsedAt(now)) ?? 0,
        [ghostTrajectories, clock]
    )

    const getStandings = useCallback((): RaceStandings => {
        const now = nowSeconds()
        const ghostScores = raceData.ghostTeams.map(ghost => ({ key: ghost.key, score: ghostScoreAt(ghost.key, now) }))
        return computeStandings(mainScoreAt(now), ghostScores, scores.totalPoints)
    }, [raceData.ghostTeams, ghostScoreAt, mainScoreAt, scores.totalPoints])

    const [standings, setStandings] = useState<RaceStandings>(getStandings)
    const [lastKnownProgress, setLastKnownProgress] = useState(0)

    // Keep the clock in step with the game timer, and let the playing team know when it has to have arrived
    useEffect(() => {
        const now = nowSeconds()
        clock.sync(remainingTime, props.roundDuration, now)
        glide.setRoundEnd(clock.roundEnd(), now)
    }, [remainingTime, props.roundDuration, clock, glide])

    useEffect(() => {
        glide.setMaxSpeed(MAX_LAPS_PER_SECOND * scores.totalPoints)
    }, [scores.totalPoints, glide])

    // New points start (or speed up) the playing team's movement towards its score
    useEffect(() => {
        glide.setTarget(scores.currentPoints, nowSeconds())
    }, [scores.currentPoints, glide])

    // Positions in the race follow the displayed scores, so they are recomputed regularly while the vehicles move
    useEffect(() => {
        const updateStandings = () => {
            const next = getStandings()
            setStandings(current => sameStandings(current, next) ? current : next)
        }
        updateStandings()
        const interval = setInterval(updateStandings, STANDINGS_UPDATE_INTERVAL_MS)
        return () => clearInterval(interval)
    }, [getStandings])

    useEffect(() => {
        if (!props.onCheckpointPassed || !raceData.selectedMap.checkpoints || raceData.selectedMap.checkpoints.length === 0) {
            return;
        }

        // Calculate total progress across all laps
        const lapsCompleted = Math.floor(scores.currentPoints / scores.totalPoints);
        const progressInLap = (scores.currentPoints % scores.totalPoints) / scores.totalPoints;
        const currentTotalProgress = lapsCompleted + progressInLap;

        // Find all checkpoints passed between the last known progress and current progress
        const newlyPassedCheckpoints = raceData.selectedMap.checkpoints.filter(checkpoint => {
            const checkpointTotalProgress = lapsCompleted + checkpoint.percentage;
            // Check if the checkpoint is between the last progress and current progress
            // ( handles the case where the last progress was in the same lap )
            if (checkpointTotalProgress > lastKnownProgress && checkpointTotalProgress <= currentTotalProgress) {
                return true;
            }
            // Check for checkpoints passed when completing a lap
            // e.g., last progress was 0.9, current is 1.1 (lap 1, 10%)
            const checkpointProgressInPreviousLap = (lapsCompleted - 1) + checkpoint.percentage;
            if (lapsCompleted > 0 && checkpointProgressInPreviousLap > lastKnownProgress && checkpointProgressInPreviousLap <= currentTotalProgress) {
                return true;
            }
            return false;
        });

        // If any checkpoints were passed, find the most recent one
        if (newlyPassedCheckpoints.length > 0) {
            // The most recent checkpoint is the one with the highest percentage among the newly passed ones
            const mostRecentCheckpoint = newlyPassedCheckpoints.reduce((prev, current) =>
                (prev.percentage > current.percentage) ? prev : current
            );
            props.onCheckpointPassed(mostRecentCheckpoint);
        }

        // Update the last known progress for the next check
        setLastKnownProgress(currentTotalProgress);

    }, [scores.currentPoints, scores.totalPoints, raceData.selectedMap.checkpoints, props.onCheckpointPassed]);

    return(
        <div>
            <MainVehicle
                racePosition={standings.mainPosition}
                lapsCompleted={standings.mainLapsCompleted}
                scoreAt={mainScoreAt}
                path={racePath.svgPath}
                isOnMinimap={props.keepClosed}
            ></MainVehicle>
            <TimeContext.Provider value={remainingTime > 0 ? props.roundDuration - remainingTime : 0}>
            <Ghosts
                    data-testid={"ghosts"}
                    path={racePath.svgPath}
                    keepClosed={props.keepClosed}
                    standings={standings}
                    scoreAt={ghostScoreAt}
                />
            </TimeContext.Provider>
        </div>
    )
}

export default RaceStatus
