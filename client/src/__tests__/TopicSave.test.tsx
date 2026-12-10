import React, { useState } from "react"
import { render, fireEvent, act, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import LecturerPlatform from "../components/LecturerPlatform/LecturerPlatform"
import { TopicDataContext } from "../contexts/TopicDataContext"
import { Exercise, Topic } from "../components/LecturerPlatform/SharedUtils"
import { Store } from "react-notifications-component"

jest.mock("../socket", () => ({
    __esModule: true,
    default: { on: jest.fn(), off: jest.fn(), emit: jest.fn() },
}))
jest.mock("react-notifications-component", () => ({
    Store: { addNotification: jest.fn() },
}))

jest.setTimeout(60000)

const study = { _id: "s1", name: "Study", abbreviation: "ST" }
const subject = { _id: "sub1", name: "ProbStat" }
const exerciseUrl = (id: number) => `https://embed.grasple.com/exercises/aaaa-${id}?id=${id}`

/** Topics the "server" received, in order */
let sent: Topic[] = []
/** When set, the next save attempt fails with this message */
let failNextSave: string | null = null

/**
 * Stands in for App: keeps the topic list and resolves/rejects saves like the server acknowledgement does.
 */
function Harness(props: { initialTopics?: Topic[], allExercises?: Exercise[] }) {
    const [allTopics, setAllTopics] = useState<Topic[]>(props.initialTopics ?? [])
    const onUpdateTopic = async (topic: Topic): Promise<Topic> => {
        sent.push(JSON.parse(JSON.stringify(topic)))
        await new Promise(resolve => setTimeout(resolve, 20))
        if (failNextSave) {
            const message = failNextSave
            failNextSave = null
            throw new Error(message)
        }
        const saved: Topic = {
            ...topic,
            _id: topic._id.startsWith("new-topic") ? "realtopic1" : topic._id,
            exercises: topic.exercises.map(exercise => ({ ...exercise, _id: exercise._id || `oid${exercise.exerciseId}`, variants: [] })),
        }
        setAllTopics(curr => curr.some(t => t._id === saved._id) ? curr.map(t => t._id === saved._id ? saved : t) : [saved, ...curr])
        return saved
    }
    return (
        <TopicDataContext.Provider value={{ allStudies: [study], allTopics, allExercises: props.allExercises ?? [], defaultTeams: [], allSubjects: [subject] }}>
            <MemoryRouter>
                <LecturerPlatform
                    loggedIn={true}
                    onUpdateExercise={() => {}}
                    onUpdateTopic={onUpdateTopic}
                    onAddDefaultTeamsForTopic={() => {}}
                    onDeleteDefaultTeamsForTopic={() => {}}
                    onDeleteVariant={() => {}}
                />
            </MemoryRouter>
        </TopicDataContext.Provider>
    )
}

const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
const sentNames = () => sent.map(topic => topic.exercises.map(exercise => exercise.name))
const notifications = () => (Store.addNotification as jest.Mock).mock.calls.map(call => call[0])

const buttonIn = (root: Element, text: string) =>
    Array.from(root.querySelectorAll("button")).find(button => button.textContent === text) as HTMLElement

/** Adds a new exercise through the single-exercise form and confirms it with the exercise's own Save button */
async function addExercise(container: HTMLElement, id: number, name: string, mandatory = false) {
    fireEvent.click(container.querySelector(".add-exercise-icon")!)
    await wait(20)
    const editing = container.querySelector(".editing-exercise") as HTMLElement
    const [nameInput, urlInput] = Array.from(editing.querySelectorAll("input[type='text']")) as HTMLInputElement[]
    fireEvent.change(urlInput, { target: { value: exerciseUrl(id) } })
    await wait(600) // the URL input validates after a short delay
    fireEvent.change(nameInput, { target: { value: name } })
    if (mandatory) fireEvent.click(editing.querySelector("input[type='checkbox']")!)
    await wait(20)
    fireEvent.click(buttonIn(editing.closest(".MuiAccordion-root")!, "Save"))
    await wait(20)
}

const exercisesSectionSave = (container: HTMLElement) =>
    fireEvent.click(buttonIn(container.querySelector(".exercises-section")!.closest(".MuiAccordionDetails-root")!.nextElementSibling!, "Save"))
const snackbarSave = () => fireEvent.click(buttonIn(document.querySelector(".MuiSnackbar-root")!, "Save"))
const editExercises = (container: HTMLElement) => fireEvent.click(container.querySelector(".exercises-section .edit-studies-icon")!)
const exerciseCount = (container: HTMLElement) => container.querySelector(".number-of-exercises")?.textContent
// The snackbar stays in the DOM while it fades out, so check that it is closing/closed rather than absent
const snackbarOpen = () => {
    const content = document.querySelector(".MuiSnackbarContent-root") as HTMLElement | null
    return content !== null && content.style.opacity !== "0"
}

async function createTopicWithFirstExercise(container: HTMLElement) {
    fireEvent.click(screen.getByText("Create New Topic"))
    await wait(20)
    fireEvent.change(container.querySelector(".name-section input")!, { target: { value: "ProbStat Midterm preparation" } })
    fireEvent.click(buttonIn(container.querySelector(".name-section")!.closest(".MuiAccordionDetails-root")!.nextElementSibling!, "Save"))
    await wait(20)
    await addExercise(container, 2825, "Ex1", true)
    exercisesSectionSave(container)
    await wait(100)
}

const existingTopic: Topic = {
    _id: "topic1",
    name: "Existing topic",
    studies: [study],
    subject: subject,
    exercises: [{ _id: "oid100", exerciseId: 100, name: "Existing", url: exerciseUrl(100), difficulty: "Easy", numOfAttempts: 1, isMandatory: true }],
}

beforeEach(() => {
    sent = []
    failNextSave = null
    jest.clearAllMocks()
})

afterAll(() => {
    jest.restoreAllMocks()
})

test("saving from the unsaved-changes bar after the topic was created sends all exercises", async () => {
    const { container } = render(<Harness />)
    await createTopicWithFirstExercise(container)
    expect(sentNames()).toEqual([["Ex1"]])

    editExercises(container)
    await wait(20)
    for (let i = 2; i <= 5; i++) await addExercise(container, 2824 + i, `Ex${i}`)
    snackbarSave()
    await wait(100)

    expect(sent).toHaveLength(2)
    expect(sent[1]._id).toBe("realtopic1")
    expect([...sentNames()[1]].sort()).toEqual(["Ex1", "Ex2", "Ex3", "Ex4", "Ex5"])
    expect(sent[1].exercises.find(exercise => exercise.name === "Ex1")?.isMandatory).toBe(true)
    expect(exerciseCount(container)).toBe("Exercises: 5")
    expect(snackbarOpen()).toBe(false)
})

test("saving an existing topic from the unsaved-changes bar works when the subject is unchanged", async () => {
    const { container } = render(<Harness initialTopics={[existingTopic]} />)
    await wait(20)
    fireEvent.click(container.querySelector(".topic-title")!)
    editExercises(container)
    await wait(20)
    await addExercise(container, 101, "New one")
    snackbarSave()
    await wait(100)

    expect(sent).toHaveLength(1)
    expect(sent[0]._id).toBe("topic1")
    expect(sent[0].subject?._id).toBe("sub1")
    expect([...sentNames()[0]].sort()).toEqual(["Existing", "New one"])
})

test("a failed save shows an error, keeps the changes and can be retried", async () => {
    const { container } = render(<Harness initialTopics={[existingTopic]} />)
    await wait(20)
    fireEvent.click(container.querySelector(".topic-title")!)
    editExercises(container)
    await wait(20)
    await addExercise(container, 101, "New one")

    failNextSave = "Exercise #101 has no URL"
    exercisesSectionSave(container)
    await wait(100)

    expect(notifications().some(n => n.type === "danger" && n.message.includes("Exercise #101 has no URL"))).toBe(true)
    expect(document.querySelector(".MuiSnackbar-root")?.textContent).toContain("Your changes have not been saved yet.")
    expect(exerciseCount(container)).toBe("Exercises: 2")

    snackbarSave()
    await wait(100)
    expect(sent).toHaveLength(2)
    expect([...sentNames()[1]].sort()).toEqual(["Existing", "New one"])
    expect(snackbarOpen()).toBe(false)
})

test("adding a batch that includes an existing exercise keeps every unsaved exercise", async () => {
    const otherExercise: Exercise = { _id: "oid500", exerciseId: 500, name: "From another topic", url: exerciseUrl(500), difficulty: "Hard", numOfAttempts: 1, isMandatory: false }
    const { container } = render(<Harness allExercises={[otherExercise]} />)
    await createTopicWithFirstExercise(container)

    editExercises(container)
    await wait(20)
    await addExercise(container, 2826, "Ex2")
    fireEvent.click(container.querySelector(".batch-exercise-icon")!)
    await wait(20)
    const batchInput = screen.getByLabelText("Paste iframe codes (one per line)")
    fireEvent.change(batchInput, { target: { value: [exerciseUrl(500), exerciseUrl(2827), exerciseUrl(2826), "not a url"].join("\n") } })
    fireEvent.click(screen.getByText("Create"))
    await wait(50)
    expect(exerciseCount(container)).toBe("Exercises: 4")

    exercisesSectionSave(container)
    await wait(100)
    expect(sent).toHaveLength(2)
    expect(sent[1].exercises.map(exercise => exercise.exerciseId).sort((a, b) => a - b)).toEqual([500, 2825, 2826, 2827])
})

test("saving while an exercise is still being edited is blocked with a warning", async () => {
    const { container } = render(<Harness initialTopics={[existingTopic]} />)
    await wait(20)
    fireEvent.click(container.querySelector(".topic-title")!)
    editExercises(container)
    await wait(20)
    fireEvent.click(container.querySelector(".add-exercise-icon")!)
    await wait(20)

    exercisesSectionSave(container)
    await wait(50)

    expect(sent).toHaveLength(0)
    expect(notifications().some(n => n.message === "Save or discard the exercise you are editing first")).toBe(true)
    expect(container.querySelector(".editing-exercise")).not.toBeNull()
})
