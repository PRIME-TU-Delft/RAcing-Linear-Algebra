import React from "react"
import { render, screen, act, fireEvent } from "@testing-library/react"
import socket from "../socket"
import QuestionStatistics from "../components/CreateGame/Lecturer/QuestionStatistics/QuestionStatistics"

const URL = "https://embed.grasple.com/exercises/7c006b24-9a43-403c-983f-ed88eb8f177d?id=123865"

const makeStat = (id: string, name: string, correct: number, wrong: number) => ({
    question: { _id: id, exerciseId: 1, url: URL, difficulty: "medium", numOfAttempts: 1, name, __v: 0 },
    correctlyAnswered: correct,
    incorrectlyAnswered: wrong,
})

describe("QuestionStatistics", () => {
    let statisticsHandler: ((data: string) => void) | undefined

    beforeEach(() => {
        statisticsHandler = undefined
        jest.spyOn(socket, "on").mockImplementation(((event: string, handler: any) => {
            if (event === "statistics") statisticsHandler = handler
            return socket
        }) as any)
        jest.spyOn(socket, "emit").mockImplementation((() => socket) as any)
        jest.spyOn(socket, "off").mockImplementation((() => socket) as any)
    })

    afterEach(() => jest.restoreAllMocks())

    const renderWithStats = () => {
        render(<QuestionStatistics onContinue={jest.fn()} />)
        act(() => {
            statisticsHandler!(
                JSON.stringify([
                    makeStat("a", "Exercise 123797", 3, 0),
                    makeStat("b", "Exercise 123835", 1, 2),
                    makeStat("c", "Exercise 123865", 0, 4),
                ])
            )
        })
    }

    it("requests statistics and shows every exercise iframe without expanding, in the received order", () => {
        renderWithStats()
        expect(socket.emit).toHaveBeenCalledWith("getLecturerStatistics")
        const frames = screen.getAllByTitle(/Question \d/)
        expect(frames).toHaveLength(3)
        frames.forEach((frame) => expect(frame.getAttribute("src")).toBe(URL))
        const names = Array.from(document.querySelectorAll(".exercise-card-name")).map((n) => n.textContent)
        expect(names).toEqual(["1.Exercise 123797", "2.Exercise 123835", "3.Exercise 123865"])
    })

    it("marking reviewed darkens the card and overview row and collapses the iframe; undo expands it", () => {
        renderWithStats()

        const buttons = screen.getAllByRole("button", { name: "Mark reviewed" })
        fireEvent.click(buttons[1])

        const card = document.querySelector('.exercise-card[data-id="b"]')!
        expect(card.classList.contains("reviewed")).toBe(true)
        expect(screen.getByTestId("overview-row-b").classList.contains("reviewed")).toBe(true)
        expect(screen.getByTestId("overview-row-a").classList.contains("reviewed")).toBe(false)
        expect(card.querySelector("iframe")).toBeNull()
        expect(screen.getAllByTitle(/Question \d/)).toHaveLength(2)

        fireEvent.click(screen.getByRole("button", { name: "✓ Reviewed" }))
        expect(card.classList.contains("reviewed")).toBe(false)
        expect(card.querySelector("iframe")).not.toBeNull()
    })

    it("shows the difficulty in the overview", () => {
        renderWithStats()
        expect(screen.getByTestId("overview-row-a").textContent).toContain("Medium")
    })

    it("shows a message when no questions were attempted", () => {
        render(<QuestionStatistics onContinue={jest.fn()} />)
        act(() => statisticsHandler!("[]"))
        expect(screen.getByText("No questions were attempted this round.")).toBeTruthy()
    })
})
