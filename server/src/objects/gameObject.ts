import { getVariantById, parseVariantToQuestion } from "../controllers/questionDBController"
import type { IQuestion } from "../models/questionModel"
import { Statistic } from "./statisticObject"
import type { User } from "./userObject"
import { checkAnswerEqual } from "../utils/latexParser"
import { CurveInterpolator } from 'curve-interpolator';
import type { IExercise } from "../models/exerciseModel"
import { IExerciseWithPopulatedVariants, ITopicWithPopulatedVariants } from "../controllers/topicVariantsDBController"
import type { University } from "../models/scoreModel"

export interface GameGhostTeam {
    teamName: string
    timeScores: number[]
    checkpoints: number[]
    study: string
    accuracy: number
}
export class Game {
    avgScore: number //The average score of the team's users
    totalScore: number //The total (sum) score of the team's users
    timeScores: number[]
    teamName: string //The name of the team
    currentTopicIndex: number //Number of the current round that is being played
    topics: ITopicWithPopulatedVariants[] //The selected rounds
    roundDurations: number[] // The durations of the rounds
    users: Map<string, User> //The map of users in the game
    checkpoints: number[] //The amount of seconds taken to reach each checkpoint
    study: string //The study of this game
    correct: number //The number of correct answers
    incorrect: number //The number of incorrect answers
    roundStartTime: number //The time the game started
    ghostTeams: GameGhostTeam[] //The ghost teams for this game
    lapEndScore: number // Number of points required to complete a single lap
    numberOfPlayersAtStart: number // Number of players at the start of the game
    allowIndividualPlacements: boolean // Whether individual placements are allowed
    university: University // Which university created this game, determines which scores it is compared against
    // Per-question statistics of the current round for the lecturer, keyed by exercise _id.
    // Kept separate from user.questions, which is trimmed and reset during a round to decide which questions to serve.
    questionStatistics: Map<string, Statistic>

    /**
     * Constructor for a game object,
     * This object can be used to easily represent a game and all values that need to be stored with it
     * @param topics the selected rounds for this game
     * @param teamName the name of the team
     * @param users a map from socketId to User, to store all the players.
     * @param university the university of the lecturer that created the game
     */
    constructor(topics: ITopicWithPopulatedVariants[], roundDurations: number[], teamName: string, users: Map<string, User>, study: string, allowIndividualPlacements: boolean, university: University) {
        this.currentTopicIndex = 0
        this.topics = topics
        this.roundDurations = roundDurations
        this.teamName = teamName
        this.avgScore = 0
        this.totalScore = 0
        this.timeScores = []
        this.users = users
        this.checkpoints = []
        this.study = study
        this.correct = 0
        this.incorrect = 0
        this.allowIndividualPlacements = allowIndividualPlacements
        this.university = university
        this.questionStatistics = new Map()
    }

    /**
     * Adds a new checkpoint to the list of checkpoints
     * @param seconds the time it took to reach this checkpoint
     */
    addCheckpoint(seconds: number) {
        const checkpoints = this.checkpoints
        checkpoints.push(seconds)
        this.checkpoints = checkpoints
    }

    /**
     * Gets a new question for a certain player and adds it to the array of used questions
     * @param userId the player that needs a new question
     * @param lobbyId the lobby that the player is in
     * @returns the new question
     */
    getNewExercise(userId: string, difficulty?: string): IExerciseWithPopulatedVariants | undefined {
        const topic = this.topics[this.currentTopicIndex]
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        if (user.isOnMandatory) return this.getMandatoryQuestion(topic, user)
        else if (difficulty !== undefined)
            return this.getDifficultyExercise(topic, user, difficulty)
        else throw Error("No difficulty was given")
    }

    /**
     * Filters the users map to find users which have not disconnected from the game, and returns the number of them
     * @returns the number of currently active users
     */
    getNumberOfActiveUsers(): number {
        return Array.from(this.users.values()).filter(x => !x.disconnected).length
    }

    /**
     * Checks whether the mandatory exercises exist for the current topic
     * @returns whether the topic contains mandatory exercises
     */
    mandatoryExercisesExistForCurrentTopic(): boolean {
        const topic = this.topics[this.currentTopicIndex]
        return topic.mandatoryExercises.length > 0
    }

    /**
     * Makes the user not on mandatory exercises anymore
     * @param userId the user id
     */
    makeUserNotOnMandatory(userId: string): void {
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        user.isOnMandatory = false
    }

    /**
     * Gets a new mandatory question
     * @param topic the current round the user is in
     * @param user the user object that needs a question
     * @returns a new question
     */
    getMandatoryQuestion(topic: ITopicWithPopulatedVariants, user: User): IExerciseWithPopulatedVariants | undefined {
        console.log("Answered: " + user.getQuestionIds().length.toString())
        console.log("Mandatories: " + topic.mandatoryExercises.length.toString())

        const numberOfAnswered = user.getQuestionIds().length
        const question = topic.mandatoryExercises[numberOfAnswered]

        if (question === undefined) throw Error("Could not generate new question")
        user.attempts = question.numOfAttempts
        this.initializeUserAttempts(question, user)
        return question
    }

    /**
     * Checks whether the user has answered all mandatory questions by looking at the number of the questions answered so far
     * @param topic the topic of the current round
     * @param user the user
     * @returns whether the user has answered all mandatory questions
     */
    allMandatoryQuestionsAnswered(userId: string): boolean {
        const topic = this.topics[this.currentTopicIndex]
        const user = this.users.get(userId)
        if (user === undefined) return false

        const numberOfAnswered = user.getQuestionIds().length
        if (numberOfAnswered >= topic.mandatoryExercises.length)
            return true

        return false
    }

    /**
     * Checks whether the user has started answering a non-mandatory question, relevant for reconnecting users
     * @param userId the id of the user
     * @returns whether the user has started answering a difficulty-based (non-mandatory) question
     */
    hasUserAttemptedNonMandatoryQuestion(userId: string): boolean {
        const topic = this.topics[this.currentTopicIndex]
        const user = this.users.get(userId)
        if (user === undefined) return false

        const numberOfAnswered = user.getQuestionIds().length
        if (numberOfAnswered >= topic.mandatoryExercises.length + 1)
            return true

        return false
    }

    /**
     * Gets a new exercise based on the seleced difficulty
     * @param round the current round the user is in
     * @param user the user object that needs a question
     * @param difficulty the difficulty of the new question
     * @returns a new exercise
     */
    getDifficultyExercise(
        topic: ITopicWithPopulatedVariants,
        user: User,
        difficulty: string
    ): IExerciseWithPopulatedVariants | undefined {
        try {
            const exerciseIds = topic.difficultyExercises
                .filter((x) => x.difficulty.toLowerCase() === difficulty.toLowerCase())
                .map((x) => x.exerciseId)

            const exerciseId = user.getRandomQuestionId(exerciseIds)
            const exercise = topic.difficultyExercises.find((x) => x.exerciseId === exerciseId)
            if (exercise === undefined) throw Error("An exercise with this id could not be found")
            user.attempts = exercise.numOfAttempts
        this.initializeUserAttempts(exercise, user)
            return exercise
        } catch (error) {
            throw error
        }
    }

    /**
     * Checks whether the user answered all questions from all difficulties
     * @param userId the id of the user
     * @returns whether all questions have been answered
     */
    checkIfUserAnsweredAllQuestions(userId: string) {

        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        
        const topic = this.topics[this.currentTopicIndex]

        const difficulties = ["easy", "medium", "hard"]
        let answeredAllQuestions = true

        difficulties.forEach(difficulty => {
            const answeredAllForDifficulty = this.checkIfUserAnsweredAllQuestionsOfDifficulty(userId, difficulty)
            answeredAllQuestions = answeredAllQuestions && answeredAllForDifficulty
        })
        
        return answeredAllQuestions
    }

    /**
     * Checks whether the user answered all questions of a particular difficulty
     * @param userId the user id
     * @param difficulty the difficulty to check
     * @returns whether the user answered all questions of a difficulty
     */
    checkIfUserAnsweredAllQuestionsOfDifficulty(userId: string, difficulty?: string) {
        if (difficulty == undefined) return false

        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")

        const topic = this.topics[this.currentTopicIndex]
        const exerciseIds = topic.difficultyExercises
                .filter((x) => x.difficulty.toLowerCase() === difficulty.toLowerCase())
                .map((x) => x.exerciseId)

        return user.checkIfUsedUpAllVariantsForDifficulty(exerciseIds)
    }

    /**
     * Event triggered when all of the questions have been answered by the user
     * @param userId user id
     */
    onUserAnsweredAllQuestions(userId: string) {
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        
        user.resetUserQuestionsAnswered()
    }

    initializeUserAttempts(exericse: IExerciseWithPopulatedVariants, user: User) {
        user.currentQuestion = exericse
        user.currentQuestionResolved = false
        user.questions = user.questions.set(exericse, { attempts: 0, correct: 0 })
    }

    /**
     * Gets (creating it if needed) the statistic of a question for the current round
     * @param question the question
     * @returns the statistic object of this question
     */
    private getQuestionStatistic(question: IExerciseWithPopulatedVariants): Statistic {
        // Questions are plain objects (not mongoose documents), so the .id virtual is not available
        const key = String(question._id ?? question.exerciseId)
        let statistic = this.questionStatistics.get(key)
        if (statistic === undefined) {
            statistic = new Statistic(question, question.difficulty, 0, 0)
            this.questionStatistics.set(key, statistic)
        }
        return statistic
    }

    /**
     * Records a single wrong attempt on the user's current question.
     * The client reports every wrong attempt inside the Grasple exercise this way, including the last one.
     * @param userId the user that made the attempt
     */
    recordWrongAttempt(userId: string): void {
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        if (user.currentQuestion === undefined || user.currentQuestionResolved) return

        this.getQuestionStatistic(user.currentQuestion).incorrectlyAnswered++
    }

    hasUserJoinedLate(userId: string): boolean {
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        return user.lastConnectionTime > this.roundStartTime
    }

    /**
     * Checks the answer for a user
     * @param userId the user
     * @param answer the answer from the user
     * @returns boolean depending on correctness of the answer
     */
    processUserAnswer(userId: string, answeredCorrectly: boolean, questionDifficulty: string): number {
        console.log(userId)
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")

        const question = user.currentQuestion
        const usedAttempts = user.questions.get(question)?.attempts ?? 0
        let score = 0

        // The question is resolved now. Its wrong attempts were already recorded through recordWrongAttempt,
        // so only a solve still has to be counted (once, even if the client reports it twice)
        if (question !== undefined && !user.currentQuestionResolved && answeredCorrectly)
            this.getQuestionStatistic(question).correctlyAnswered++
        user.currentQuestionResolved = true

        //Case of incorrect answer
        if (!answeredCorrectly) {
            user.attempts--
            // The client only reports an incorrect answer once all attempts on the question are used up
            this.incorrect++
            user.resetUserStreak(questionDifficulty)
            //Increases the amount of attempts used for this question
            user.questions = user.questions.set(question, {
                attempts: usedAttempts + 1,
                correct: 0,
            })
        } else {
            //Calculate score and update values
            score = this.calculateScore(question, user)
            user.continueUserStreak(questionDifficulty)
            user.score += score
            this.totalScore += score
            this.avgScore = this.totalScore / this.getNumberOfActiveUsers()

            user.attempts = 3
            this.correct++
            //Sets the correctlyAnswered value to 1
            user.questions = user.questions.set(question, { attempts: usedAttempts, correct: 1 })
        }
        return score
    }

    /* Calculates the score a player will receive for answering a question
     * @param question the question that has been answered
     * @param user the user that answered the question
     * @returns the amount of score gained
     */
    
    calculateScore(exercise: IExercise, user: User) {
        const difficulty = exercise.difficulty.toLowerCase()
        const difficulties = ["easy", "medium", "hard", "mandatory"]
        const scores = [10, 50, 150, 50]

        const scoreIdx = difficulties.indexOf(difficulty)
        if (scoreIdx == -1) {
            throw new Error("The difficulty of this question is invalid")
        }

        let score = scores.at(scoreIdx)
        if (score == undefined)
            score = 0
        
        const multiplier = user.getStreakMultiplier(difficulty)

        return score * multiplier
    }

    /**
     * Calculates and stores the current score into the list of time scores
     * The value is scaled down based on player number and round duration
     */
    addNewTimeScore() {
        const currentTotalScore = this.totalScore
        const numberOfPlayers = Math.max(this.getNumberOfActiveUsers(), this.numberOfPlayersAtStart)
        const roundDuration = this.roundDurations[this.currentTopicIndex]

        const newTimeScore = currentTotalScore / (numberOfPlayers * roundDuration)
        this.timeScores.push(newTimeScore)
    }

    /**
     * Gets the interpolated score points for a given ghost team scores
     * @param ghostTeamScores the time scores array of the ghost team
     * @param deltaT the delta T being used
     * @returns a list of interpolated points for the given round to be used for this ghost team
     */
    getGhostTeamTimePointScores(ghostTeamScores: number[]) {
        const numberOfTimePoints = Math.floor(this.roundDurations[this.currentTopicIndex] / 20)
        const points = ghostTeamScores.map((x, index) => [index * 30, x])
        const interp = new CurveInterpolator(points, { tension: 0.2, alpha: 0.5 });
        const timePoints = this.getTimePointsForTeam(numberOfTimePoints)
        const finalScore = ghostTeamScores[ghostTeamScores.length - 1] * this.roundDurations[this.currentTopicIndex] * this.getNumberOfActiveUsers()

        // The spline overshoots around plateaus in the score data, so the interpolated scores can dip.
        // Scores are cumulative, so keep them non-decreasing and never above the final score,
        // otherwise the ghost teams move backwards on the track
        let previousScore = 0
        const result = timePoints.map(x => {
            const interpolatedNormalizedScore = interp.getPointAt(x / this.roundDurations[this.currentTopicIndex])[1];
            const interpolatedScore = Math.max(0, interpolatedNormalizedScore) * this.roundDurations[this.currentTopicIndex] * this.getNumberOfActiveUsers();
            const score = Math.min(finalScore, Math.max(previousScore, interpolatedScore))
            previousScore = score
            return {
                timePoint: x,
                score: score
            };
        });

        // Modify the score of the last element
        const lastElement = result[result.length - 1]
        if (lastElement !== undefined) {
            lastElement.score = finalScore
            result[result.length - 1] = lastElement
        }

        return result
    }

    /**
     * Gets a random distribution of time points across the round duration interval that are to be used for score updating
     * @param numberOfTimePoints the number of time points to generate
     * @returns an array of time points in seconds across the interval
     */
    getTimePointsForTeam(numberOfTimePoints: number) {
        const timePoints: number[] = [];
        const maxDuration = this.roundDurations[this.currentTopicIndex] * 1000; // Convert duration to milliseconds
        let currentTime = 0;
      
        for (let i = numberOfTimePoints + 1; i > 1; i--) {
            // Generate a random number between 0.5 and 2
            const factor = Math.random() * 1.5 + 0.5;
            const averageInterval = (maxDuration - currentTime) / i;
            // Calculate the interval based on the factor
            const intervalTime = averageInterval * factor;
            currentTime += intervalTime;
            if (currentTime < maxDuration) {
                timePoints.push(currentTime);
            }
        }
      
        return timePoints.map((time) => Math.floor(time / 1000)); // Convert back to seconds
    }

    /**
     * Transforms the normalized score values into the appropriate values for the current round
     * @param ghostTeamScores the array of points given by the curve interpolation library
     *  representing interpolated ghost team scores
     * @returns the scaled up values for the scores based on current number of players and round duration
     */
    transformGhostTeamScoresForCurrentRound(ghostTeamScores: number[][]) {
        return ghostTeamScores.map(x => x[1] * this.getNumberOfActiveUsers() * this.roundDurations[this.currentTopicIndex])
    }

    /**
     * Helper function to check if the mandatory questions are done for a user
     * @param userId the player to check for
     * @returns if user has already asnwered x mandatory questions
     */
    isMandatoryDone(userId: string): boolean {
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        return !user.isOnMandatory
    }

    /**
     * Gets the statistics of the current round for the lecturer:
     * per question, how many players solved it (correctlyAnswered) and how many wrong attempts were made (incorrectlyAnswered).
     * Questions that were handed out but never attempted are left out.
     * @returns the statistics, the questions with the most wrong attempts first, then the lowest accuracy first
     */
    calculateStatistics(): Statistic[] {
        const accuracy = (s: Statistic) => s.correctlyAnswered / (s.correctlyAnswered + s.incorrectlyAnswered)

        return Array.from(this.questionStatistics.values())
            .filter((s) => s.correctlyAnswered + s.incorrectlyAnswered > 0)
            .sort((a, b) =>
                b.incorrectlyAnswered - a.incorrectlyAnswered
                || accuracy(a) - accuracy(b)
                || String(a.question.name).localeCompare(String(b.question.name))
            )
    }

    /**
     * Checks how many attempts a user has left
     * @param userId the id of the user
     * @returns the amount of attempts remaining
     */
    attemptChecker(userId: string): number {
        const user = this.users.get(userId)
        if (user === undefined) throw Error("This user is not in this game")
        return user.attempts
    }

    /**
     * Gets the amount of mandatory questions in this round
     * @returns the amount of mandatory questions
     */
    getMandatoryNum(): number {
        const topic = this.topics[this.currentTopicIndex]
        return topic.mandatoryExercises.length
    }
}
