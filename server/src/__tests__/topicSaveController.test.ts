import { saveTopicWithExercises, TopicSaveExercise, validateTopicSaveInput } from "../controllers/topicSaveController"
import { addVariant, updateExercise } from "../controllers/exerciseDBController"
import { updateTopic } from "../controllers/topicVariantsDBController"
import { Exercise } from "../models/exerciseModel"

jest.mock("../controllers/exerciseDBController")
jest.mock("../controllers/topicVariantsDBController")
jest.mock("../models/exerciseModel", () => ({ Exercise: { findOne: jest.fn() } }))

const mockUpdateExercise = updateExercise as jest.Mock
const mockAddVariant = addVariant as jest.Mock
const mockUpdateTopic = updateTopic as jest.Mock
const mockFindOne = Exercise.findOne as jest.Mock

const makeExercise = (id: number, overrides: Partial<TopicSaveExercise> = {}): TopicSaveExercise => ({
    exerciseId: id,
    updateData: { url: `https://embed.grasple.com/exercises/x?id=${id}`, difficulty: "Easy", numOfAttempts: 1, name: `Ex${id}` },
    isMandatory: false,
    variants: [],
    ...overrides,
})

describe("validateTopicSaveInput", () => {
    test("accepts a valid topic", () => {
        expect(validateTopicSaveInput("Topic", [makeExercise(1), makeExercise(2)])).toBeNull()
    })

    test("rejects a missing name or empty exercise list", () => {
        expect(validateTopicSaveInput("  ", [makeExercise(1)])).toMatch(/name/)
        expect(validateTopicSaveInput("Topic", [])).toMatch(/at least one exercise/)
    })

    test("rejects duplicate exercises and variants that duplicate an exercise", () => {
        expect(validateTopicSaveInput("Topic", [makeExercise(1), makeExercise(1)])).toMatch(/more than once/)
        const withVariant = makeExercise(1, { variants: [{ _id: "", exerciseId: 2, url: "u" }] })
        expect(validateTopicSaveInput("Topic", [withVariant, makeExercise(2)])).toMatch(/more than once/)
    })

    test("ignores variants that are already stored", () => {
        const withStoredVariant = makeExercise(1, { variants: [{ _id: "abc", exerciseId: 1, url: "u" }] })
        expect(validateTopicSaveInput("Topic", [withStoredVariant])).toBeNull()
    })

    test("rejects exercises with missing data", () => {
        expect(validateTopicSaveInput("Topic", [makeExercise(1, { updateData: { url: "", difficulty: "Easy", numOfAttempts: 1, name: "a" } })])).toMatch(/no URL/)
        expect(validateTopicSaveInput("Topic", [makeExercise(-1)])).toMatch(/Invalid Grasple exercise ID/)
    })
})

describe("saveTopicWithExercises", () => {
    beforeEach(() => {
        jest.resetAllMocks()
        mockUpdateExercise.mockImplementation(async (id: number) => ({ _id: `oid${id}`, groupId: `group${id}` }))
        mockUpdateTopic.mockImplementation(async (topicId: string, name: string, exercises: unknown) => ({ _id: "t1", name, exercises }))
        mockFindOne.mockResolvedValue(null)
    })

    test("saves every exercise and links all of them to the topic", async () => {
        const exercises = Array.from({ length: 25 }, (_, i) => makeExercise(2825 + i, { isMandatory: i === 0 }))
        await saveTopicWithExercises("t1", "ProbStat", exercises, ["s1"], "sub1")

        expect(mockUpdateExercise).toHaveBeenCalledTimes(25)
        const linked = mockUpdateTopic.mock.calls[0][2]
        expect(linked).toHaveLength(25)
        expect(linked[0]).toEqual({ _id: "oid2825", isMandatory: true })
        expect(mockUpdateTopic).toHaveBeenCalledWith("t1", "ProbStat", expect.any(Array), ["s1"], "sub1")
    })

    test("rejects invalid input before writing anything", async () => {
        await expect(saveTopicWithExercises("t1", "ProbStat", [makeExercise(1), makeExercise(1)], [], "")).rejects.toThrow(/more than once/)
        expect(mockUpdateExercise).not.toHaveBeenCalled()
        expect(mockUpdateTopic).not.toHaveBeenCalled()
    })

    test("does not update the topic when an exercise fails", async () => {
        mockUpdateExercise.mockImplementation(async (id: number) => {
            if (id === 2) throw new Error("db failure")
            return { _id: `oid${id}`, groupId: `group${id}` }
        })
        await expect(saveTopicWithExercises("t1", "ProbStat", [makeExercise(1), makeExercise(2)], [], "")).rejects.toThrow("db failure")
        expect(mockUpdateTopic).not.toHaveBeenCalled()
    })

    test("creates new variants, and skips ones already in the exercise's group (safe retry)", async () => {
        mockFindOne.mockImplementation(async ({ exerciseId }: { exerciseId: number }) =>
            exerciseId === 11 ? { _id: "oid11", groupId: "group1" } : null)
        const exercise = makeExercise(1, { variants: [
            { _id: "", exerciseId: 11, url: "u11" },
            { _id: "", exerciseId: 12, url: "u12" },
        ] })
        await saveTopicWithExercises("t1", "ProbStat", [exercise], [], "")

        expect(mockAddVariant).toHaveBeenCalledTimes(1)
        expect(mockAddVariant).toHaveBeenCalledWith("oid1", expect.objectContaining({ exerciseId: 12, url: "u12" }))
        expect(mockUpdateTopic).toHaveBeenCalled()
    })

    test("rejects a variant that already exists as a separate exercise", async () => {
        mockFindOne.mockResolvedValue({ _id: "oid99", groupId: "otherGroup" })
        const exercise = makeExercise(1, { variants: [{ _id: "", exerciseId: 99, url: "u" }] })
        await expect(saveTopicWithExercises("t1", "ProbStat", [exercise], [], "")).rejects.toThrow(/already exists as a separate exercise/)
        expect(mockUpdateTopic).not.toHaveBeenCalled()
    })
})
