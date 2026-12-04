import { currentGhostIsOpen } from "../Ghosts/GhostService"

export interface GhostStanding {
    position: number        // index of the ghost in the race ranking (0 is first)
    lapsCompleted: number
    isOpen: boolean         // whether the ghost is shown expanded, with its position
}

export interface RaceStandings {
    mainPosition: number            // index of the playing team in the race ranking (0 is first)
    mainLapsCompleted: number
    ghosts: Record<number, GhostStanding>   // standing of every ghost team, by ghost key
    ghostsMoving: boolean           // whether any ghost team has left the start
}

/**
 * Computes the race ranking from the scores the teams are currently displayed at,
 * so that positions always match what is seen on the track.
 * Ties are resolved in favour of the playing team, then in the order of the ghosts.
 * @param mainScore displayed score of the playing team
 * @param ghostScores displayed score of every ghost team
 * @param lapPoints number of points in one lap of the race
 */
export function computeStandings(mainScore: number, ghostScores: { key: number, score: number }[], lapPoints: number): RaceStandings {
    const teams = [{ key: -1, score: mainScore, isGhost: false }, ...ghostScores.map(x => ({ ...x, isGhost: true }))]
    const ranking = [...teams].sort((a, b) => b.score - a.score)  // stable sort keeps the tie order
    const lapsFor = (score: number) => (lapPoints > 0 ? Math.floor(score / lapPoints) : 0)

    const mainPosition = ranking.findIndex(x => !x.isGhost)
    const ghosts: Record<number, GhostStanding> = {}
    ranking.forEach((team, position) => {
        if (!team.isGhost) return
        ghosts[team.key] = {
            position,
            lapsCompleted: lapsFor(team.score),
            isOpen: currentGhostIsOpen(position, mainPosition),
        }
    })

    return {
        mainPosition,
        mainLapsCompleted: lapsFor(mainScore),
        ghosts,
        ghostsMoving: ghostScores.some(x => x.score > 0),
    }
}

/**
 * Whether two standings would display the same, so re-rendering can be skipped.
 */
export function sameStandings(a: RaceStandings, b: RaceStandings): boolean {
    if (a.mainPosition !== b.mainPosition || a.mainLapsCompleted !== b.mainLapsCompleted || a.ghostsMoving !== b.ghostsMoving) return false

    const keys = Object.keys(a.ghosts)
    if (keys.length !== Object.keys(b.ghosts).length) return false

    return keys.every(key => {
        const x = a.ghosts[Number(key)]
        const y = b.ghosts[Number(key)]
        return y !== undefined && x.position === y.position && x.lapsCompleted === y.lapsCompleted && x.isOpen === y.isOpen
    })
}

/**
 * Position along the race path, as a CSS offset-distance percentage, for a score.
 * Every lap starts again at the beginning of the (closed) path.
 */
export function trackOffsetPercent(score: number, lapPoints: number): number {
    if (!(lapPoints > 0) || !(score > 0)) return 0
    return ((score % lapPoints) / lapPoints) * 100
}
