/**
 * End-to-end check of the lecturer's question statistics screen.
 *
 * Runs the real socket handlers with two simulated players that send exactly the events the client sends
 * (see client/src/components/Game/Game.tsx):
 *  - "wrongAttemptMade" for every wrong attempt inside the Grasple iframe (including the last one),
 *  - "questionAnswered", true  once the question is solved,
 *  - "questionAnswered", false once all attempts are used up AND the player clicks to continue.
 * Only the database calls are stubbed.
 */
import { createServer, type Server } from "http"
import type { AddressInfo } from "net"
import mongoose from "mongoose"
import { io as ioc, type Socket as ClientSocket } from "socket.io-client"
import app from "../app"
import { Game } from "../objects/gameObject"
import { User } from "../objects/userObject"
import { endRound, games } from "../controllers/gameController"

const topicVariantsDBController = require("../controllers/topicVariantsDBController")
const exerciseStatDBController = require("../controllers/exerciseStatDBController")
const scoreDBController = require("../controllers/scoreDBController")

interface ReceivedStatistic {
    question: { _id: string; name: string; difficulty: string }
    correctlyAnswered: number
    incorrectlyAnswered: number
}

function makeExercise(exerciseId: number, name: string, difficulty: string): any {
    const _id = new mongoose.Types.ObjectId()
    const base = { _id, exerciseId, url: `https://grasple.test/${exerciseId}`, difficulty, numOfAttempts: 3, name }
    return { ...base, variants: [{ ...base }] }
}

function makeTopic(name: string) {
    return {
        _id: new mongoose.Types.ObjectId(),
        name,
        studies: [],
        mandatoryExercises: [makeExercise(1, `${name} M1`, "mandatory")],
        difficultyExercises: [
            makeExercise(2, `${name} E1`, "easy"),
            makeExercise(3, `${name} E2`, "easy"),
            makeExercise(4, `${name} H1`, "hard"),
        ],
    }
}

function once<T = any>(socket: ClientSocket, event: string, timeoutMs = 3000): Promise<T[]> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${event}"`)), timeoutMs)
        socket.once(event, (...args: T[]) => {
            clearTimeout(timer)
            resolve(args)
        })
    })
}

/** Resolves once the server has processed everything this socket emitted before (events are handled in order) */
async function sync(socket: ClientSocket) {
    const reply = once(socket, "mandatoryNum")
    socket.emit("getMandatoryNum")
    await reply
}

async function requestQuestion(socket: ClientSocket, difficulty?: string): Promise<any> {
    const reply = once(socket, "get-next-grasple-question")
    if (difficulty === undefined) socket.emit("getNewQuestion")
    else socket.emit("getNewQuestion", difficulty)
    const [exercise] = await reply
    return exercise
}

describe("Question statistics through the socket handlers", () => {
    let server: Server
    let url: string
    const sockets: ClientSocket[] = []

    const connect = async () => {
        const socket = ioc(url, { forceNew: true, transports: ["websocket"] })
        sockets.push(socket)
        await once(socket, "connect")
        return socket
    }

    beforeAll(async () => {
        jest.spyOn(console, "log").mockImplementation(() => {})
        jest.spyOn(console, "error").mockImplementation(() => {})
        jest.spyOn(exerciseStatDBController, "saveExerciseStat").mockResolvedValue(undefined)
        jest.spyOn(scoreDBController, "getGhostTrainScores").mockResolvedValue([])
        jest.spyOn(scoreDBController, "saveNewScore").mockResolvedValue(undefined)
        jest.spyOn(scoreDBController, "getAllScores").mockResolvedValue([])

        server = createServer(app)
        require("../socketConnection").getIo(server)
        await new Promise<void>((resolve) => server.listen(0, resolve))
        url = `http://localhost:${(server.address() as AddressInfo).port}`
    })

    afterAll(async () => {
        sockets.forEach((s) => s.close())
        await new Promise((resolve) => server.close(resolve))
        jest.restoreAllMocks()
        games.clear()
    })

    test("counts every wrong attempt, every solve, and only questions that were actually attempted", async () => {
        const topic = makeTopic("T")
        jest.spyOn(topicVariantsDBController, "getSelectedITopicsWithVariants").mockResolvedValue([topic])
        const lobbyId = 9001

        const lecturer = await connect()
        lecturer.emit("createLobby", lobbyId)
        const p1 = await connect()
        const p2 = await connect()

        const bothJoined = new Promise<void>((resolve) =>
            lecturer.on("new-player-joined", (n: number) => n === 2 && resolve())
        )
        p1.emit("joinLobby", lobbyId, "user-1")
        p2.emit("joinLobby", lobbyId, "user-2")
        await bothJoined

        const started = Promise.all([once(p1, "round-started"), once(p2, "round-started")])
        lecturer.emit("startGame", lobbyId, ["T"], [600], "CSE", "Team", false)
        await started
        const raceStarted = Promise.all([once(p1, "race-started"), once(p2, "race-started")])
        lecturer.emit("beginRace")
        await raceStarted

        // --- Mandatory question ---
        expect((await requestQuestion(p1)).name).toBe("T M1")
        expect((await requestQuestion(p2)).name).toBe("T M1")

        // Player 1: two wrong attempts, then solves it
        p1.emit("wrongAttemptMade")
        p1.emit("wrongAttemptMade")
        const right = once(p1, "rightAnswer")
        p1.emit("questionAnswered", true, "mandatory")
        await right

        // Player 2: uses up all 3 attempts and clicks to continue
        p2.emit("wrongAttemptMade")
        p2.emit("wrongAttemptMade")
        p2.emit("wrongAttemptMade")
        p2.emit("questionAnswered", false, "mandatory")
        await sync(p2)

        // --- Difficulty questions ---
        // Player 1 solves an easy question on the first try
        const firstEasy = await requestQuestion(p1, "easy")
        const right2 = once(p1, "rightAnswer")
        p1.emit("questionAnswered", true, "easy")
        await right2

        // Player 2 gets the hard question, makes a wrong attempt, gets the same question served again
        // (what happens when the client re-requests, e.g. after a reload), and makes another wrong attempt.
        // The round then ends before the question is resolved.
        expect((await requestQuestion(p2, "hard")).name).toBe("T H1")
        p2.emit("wrongAttemptMade")
        expect((await requestQuestion(p2, "hard")).name).toBe("T H1")
        p2.emit("wrongAttemptMade")
        await sync(p2)

        // Player 1 receives another easy question but the round ends before they attempt it
        const secondEasy = await requestQuestion(p1, "easy")
        expect(secondEasy.name).not.toBe(firstEasy.name)
        await sync(p1)

        // --- Round ends, lecturer opens the statistics screen ---
        lecturer.emit("endRound")
        const statsReply = once<string>(lecturer, "statistics")
        lecturer.emit("getLecturerStatistics")
        const stats: ReceivedStatistic[] = JSON.parse((await statsReply)[0])

        const summary = stats.map((s) => [s.question.name, s.correctlyAnswered, s.incorrectlyAnswered])
        expect(summary).toEqual([
            // Sorted by wrong attempts (most first)
            ["T M1", 1, 5],
            ["T H1", 0, 2],
            [firstEasy.name, 1, 0],
        ])

        // The team accuracy saved at the end of the round: 2 questions solved, 1 failed
        expect(scoreDBController.saveNewScore).toHaveBeenCalledTimes(1)
        const savedAccuracy = (scoreDBController.saveNewScore as jest.Mock).mock.calls[0][6]
        expect(savedAccuracy).toBe(66)

        // Asking again (e.g. React re-mounting the screen) gives the same answer
        const statsReply2 = once<string>(lecturer, "statistics")
        lecturer.emit("getLecturerStatistics")
        expect(JSON.parse((await statsReply2)[0])).toEqual(stats)
    })

    test("does not crash the handler when the lecturer socket is not linked to a lobby", async () => {
        const stranger = await connect()
        const reply = once<string>(stranger, "statistics")
        stranger.emit("getLecturerStatistics")
        expect(JSON.parse((await reply)[0])).toEqual([])
    })
})

describe("Game statistics bookkeeping", () => {
    function setup(topicCount = 1) {
        const topics = Array.from({ length: topicCount }, (_, i) => makeTopic(`R${i}`))
        const users = new Map([
            ["a", new User()],
            ["b", new User()],
        ])
        const game = new Game(topics as any, topics.map(() => 600), "Team", users, "CSE", false, "external")
        games.set("1", game)
        return { game, topics }
    }

    afterEach(() => games.clear())

    test("an empty round produces no statistics", () => {
        const { game } = setup()
        game.getNewExercise("a")
        game.getNewExercise("b")
        expect(game.calculateStatistics()).toEqual([])
    })

    test("a duplicate answer event for an already resolved question is not counted twice", () => {
        const { game } = setup()
        game.getNewExercise("a")
        game.recordWrongAttempt("a")
        game.processUserAnswer("a", true, "mandatory")
        game.processUserAnswer("a", true, "mandatory")
        game.recordWrongAttempt("a")

        const [stat] = game.calculateStatistics()
        expect([stat.correctlyAnswered, stat.incorrectlyAnswered]).toEqual([1, 1])
    })

    test("statistics survive the per-user question bookkeeping being reset or trimmed", () => {
        const { game } = setup()
        game.getNewExercise("a")
        game.recordWrongAttempt("a")
        game.processUserAnswer("a", true, "mandatory")

        // Both of these happen during a round (all variants used up, reconnecting player)
        const user = game.users.get("a")!
        user.resetUserQuestionsAnswered()
        user.questions = new Map()

        const [stat] = game.calculateStatistics()
        expect([stat.correctlyAnswered, stat.incorrectlyAnswered]).toEqual([1, 1])
    })

    test("statistics are per round and a late event from the previous round does not leak into the next", () => {
        const { game, topics } = setup(2)
        game.getNewExercise("a")
        game.recordWrongAttempt("a")
        expect(game.calculateStatistics()).toHaveLength(1)

        endRound(1)
        // Wrong attempt that was still in flight when the round ended
        game.recordWrongAttempt("a")
        game.processUserAnswer("a", true, "mandatory")
        expect(game.calculateStatistics()).toEqual([])

        game.getNewExercise("b")
        game.processUserAnswer("b", true, "mandatory")
        const stats = game.calculateStatistics()
        expect(stats.map((s) => s.question.name)).toEqual([topics[1].mandatoryExercises[0].name])
    })

    test("sorting is stable and well defined (no NaN accuracies)", () => {
        const { game } = setup()
        const a = game.users.get("a")!
        a.isOnMandatory = false
        const b = game.users.get("b")!
        b.isOnMandatory = false

        // E1/E2: same number of wrong attempts, different accuracy. H1: most wrong attempts, never solved.
        const first = game.getNewExercise("a", "easy")!
        game.recordWrongAttempt("a")
        game.processUserAnswer("a", true, "easy")
        const second = game.getNewExercise("a", "easy")!
        game.recordWrongAttempt("a")
        game.processUserAnswer("a", false, "easy")
        game.getNewExercise("b", "hard")
        game.recordWrongAttempt("b")
        game.recordWrongAttempt("b")

        const stats = game.calculateStatistics()
        expect(stats.map((s) => [s.question.name, s.correctlyAnswered, s.incorrectlyAnswered])).toEqual([
            ["R0 H1", 0, 2],
            [second.name, 0, 1],
            [first.name, 1, 1],
        ])
    })
})
