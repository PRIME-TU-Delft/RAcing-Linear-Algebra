import { Exercise } from "../models/exerciseModel"
import { addVariant, updateExercise } from "./exerciseDBController"
import { ITopicDataWithVariants, updateTopic } from "./topicVariantsDBController"

export interface TopicSaveExercise {
    exerciseId: number
    updateData: { url: string, difficulty: string, numOfAttempts: number, name: string }
    isMandatory: boolean
    variants?: { _id: string, exerciseId: number, url: string }[]
}

export interface TopicSaveResponse {
    ok: boolean
    topic?: ITopicDataWithVariants
    error?: string
}

const isValidGraspleId = (id: unknown): id is number => Number.isInteger(id) && (id as number) >= 0

/**
 * Checks the whole topic before anything is written, so an invalid exercise cannot leave
 * the database half-updated. Returns a message describing the first problem, or null if the input is valid.
 */
export function validateTopicSaveInput(name: unknown, exercises: unknown): string | null {
    if (typeof name !== "string" || name.trim() === "") return "The topic must have a name"
    if (!Array.isArray(exercises) || exercises.length === 0) return "The topic must have at least one exercise"

    const usedIds = new Set<number>()
    for (const exercise of exercises as TopicSaveExercise[]) {
        if (!exercise || !isValidGraspleId(exercise.exerciseId)) {
            return `Invalid Grasple exercise ID: ${exercise?.exerciseId}`
        }
        const data = exercise.updateData
        if (!data || typeof data.url !== "string" || data.url === "") return `Exercise #${exercise.exerciseId} has no URL`
        if (typeof data.name !== "string" || data.name === "") return `Exercise #${exercise.exerciseId} has no name`
        if (typeof data.difficulty !== "string" || data.difficulty === "") return `Exercise #${exercise.exerciseId} has no difficulty`
        if (!Number.isFinite(data.numOfAttempts)) return `Exercise #${exercise.exerciseId} has an invalid number of attempts`
        if (usedIds.has(exercise.exerciseId)) return `Exercise #${exercise.exerciseId} appears more than once in the topic`
        usedIds.add(exercise.exerciseId)
    }

    // Only variants that still have to be created (empty _id) need checking; stored variants already exist
    for (const exercise of exercises as TopicSaveExercise[]) {
        for (const variant of exercise.variants ?? []) {
            if (variant._id !== "") continue
            if (!isValidGraspleId(variant.exerciseId)) return `Invalid Grasple ID for a variant of exercise #${exercise.exerciseId}: ${variant.exerciseId}`
            if (typeof variant.url !== "string" || variant.url === "") return `Variant #${variant.exerciseId} of exercise #${exercise.exerciseId} has no URL`
            if (usedIds.has(variant.exerciseId)) return `Exercise #${variant.exerciseId} is used more than once in the topic (as an exercise or a variant)`
            usedIds.add(variant.exerciseId)
        }
    }

    return null
}

/**
 * Creates/updates every exercise (and new variant) of the topic, then stores the topic itself.
 * Exercises are processed one at a time, and saving again after a partial failure is safe:
 * existing exercises are updated in place and variants that already belong to the exercise are skipped.
 */
export async function saveTopicWithExercises(
    topicId: string,
    name: string,
    exercises: TopicSaveExercise[],
    studyIds: string[],
    subjectId: string
): Promise<ITopicDataWithVariants> {
    const problem = validateTopicSaveInput(name, exercises)
    if (problem) throw new Error(problem)

    const savedExercises: { _id: string, isMandatory: boolean }[] = []

    for (const exercise of exercises) {
        const savedExercise = await updateExercise(exercise.exerciseId, exercise.updateData)
        if (!savedExercise) {
            throw new Error(`Failed to update or create exercise #${exercise.exerciseId}`)
        }

        for (const variant of exercise.variants ?? []) {
            if (variant._id !== "") continue

            const existing = await Exercise.findOne({ exerciseId: variant.exerciseId })
            if (existing) {
                // Already added to this exercise, e.g. by an earlier save attempt that failed later on
                if (String(existing.groupId) === String(savedExercise.groupId)) continue
                throw new Error(`Exercise #${variant.exerciseId} already exists as a separate exercise, so it cannot be added as a variant of #${exercise.exerciseId}`)
            }

            await addVariant(savedExercise._id, {
                exerciseId: variant.exerciseId,
                url: variant.url,
                difficulty: exercise.updateData.difficulty,
                numOfAttempts: exercise.updateData.numOfAttempts,
                name: `Variant of #${exercise.exerciseId}`
            })
        }

        savedExercises.push({ _id: String(savedExercise._id), isMandatory: exercise.isMandatory })
    }

    return await updateTopic(topicId, name, savedExercises, studyIds, subjectId)
}
