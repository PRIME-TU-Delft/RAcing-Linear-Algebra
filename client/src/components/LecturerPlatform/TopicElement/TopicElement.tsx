import { Accordion, AccordionDetails, AccordionSummary, Divider, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Button, ToggleButton, AccordionActions, TextField, List, ListItem, ListItemText, Snackbar, Typography, MenuItem, Select, SelectChangeEvent } from "@mui/material"
import "./TopicElement.css"
import React, { useContext, useEffect, useRef, useState } from "react"
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faBars, faBarsStaggered, faCircleInfo, faDice, faFileImport, faFloppyDisk, faGear, faGrip, faLink, faPen, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons'
import StudyEdit from "./StudyEdit/StudyEdit"
import ExerciseElement from "../ExerciseElement/ExerciseElement"
import { Store } from 'react-notifications-component'
import { Tooltip } from "react-tooltip"
import { Exercise, ExerciseVariant, Study, Topic, Subject } from "../SharedUtils"
import socket from "../../../socket"
import { DefaultTeamsData, TopicDataContext } from "../../../contexts/TopicDataContext"
import { DragDropContext, Draggable, Droppable, DropResult } from "react-beautiful-dnd"
import ExerciseURLInput from "../ExerciseElement/ExerciseURLInput/ExerciseURLInput"
import { getVariantNumberColor } from "../FunctionUtils"


interface ExerciseListElement {
    exercise: Exercise,
    incompleteExercise: boolean
}

type TopicSection = "name" | "studies" | "subject" | "exercises"
const ALL_SECTIONS: TopicSection[] = ["name", "studies", "subject", "exercises"]

interface Props {
    _id: string,
    name: string,
    studies: Study[],
    exercises: Exercise[],
    subject?: Subject,
    allSubjects: Subject[],
    // Resolves once the server has confirmed the topic was saved, rejects if saving failed
    onUpdateTopic: (topicData: Topic) => Promise<unknown>,
    discardNewTopic: () => void,
    availableGraspleIds: number[]
    defaultTeamsData: DefaultTeamsData
    onAddDefaultTeams: (teamsToAddCount: number, avgTimePerQuestion: number) => void
    onDeleteDefaultTeams: () => void
    onDeleteVariant: (original_id: string, variantExerciseid: number) => void
}

function TopicElement(props: Props) {
    const [manuallyExpanded, setManuallyExpanded] = useState<boolean>(false)
    const [changingStudies, setChangingStudies] = useState<boolean>(false)
    const [changingSubject, setChangingSubject] = useState<boolean>(false)
    const [editingExerciseIndex, setEditingExerciseIndex] = useState<number>(-1)
    const [exercisesMode, setExercisesMode] = useState<string>("")
    const [exercises, setExercises] = useState<ExerciseListElement[]>([])
    const [sortedExercises, setSortedExercises] = useState<ExerciseListElement[]>([])
    const [editName, setEditName] = useState<boolean>(false)
    const [newName, setNewName] = useState<string>("")
    const [selectedSubject, setSelectedSubject] = useState<Subject | undefined>(undefined)
    const [openDialog, setOpenDialog] = useState<boolean>(false)
    const [exerciseToDelete, setExerciseToDelete] = useState<number>(-1)

    const [isManageVariantsDialogOpen, setIsManageVariantsDialogOpen] = useState(false)
    const [selectedVariantExerciseIndex, setSelectedVariantExerciseIndex] = useState<number | null>(null)

    const topicDataContext = useContext(TopicDataContext)

    // Changes that were applied locally but are not (yet) confirmed as saved by the server
    const [dirty, setDirty] = useState<boolean>(false)
    const [saving, setSaving] = useState<boolean>(false)
    const savingRef = useRef<boolean>(false)

    const [newTopicData, setNewTopicData] = useState<Topic>({
        _id: "",
        name: "",
        studies: [],
        exercises: [],
        subject: undefined
    })

    const [studies, setStudies] = useState<Study[]>([])
    const [draftStudies, setDraftStudies] = useState<Study[]>([])

    const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false)
    const [isExistingExerciseDialogOpen, setIsExistingExerciseDialogOpen] = useState(false)
    const [existingExerciseGraspleId, setExistingExerciseGraspleId] = useState<number>(-1)
    const [searchInput, setSearchInput] = useState("")
    const [matchingExercises, setMatchingExercises] = useState<number[]>([])
    const notificationFlags = useRef<{ [key: string]: boolean }>({});

    const [isBatchDialogOpen, setIsBatchDialogOpen] = useState<boolean>(false);
    const [batchDifficulty, setBatchDifficulty] = useState<string>("Easy");
    const [batchText, setBatchText] = useState<string>("");
    const [changingTeams, setChangingTeams] = useState<boolean>(false);
    const [isFakeTeamsDialogOpen, setIsFakeTeamsDialogOpen] = useState(false)
    const [newFakeTeamsCount, setNewFakeTeamsCount] = useState(1)
    const [avgTimePerQuestion, setAvgTimePerQuestion] = useState(60)
    const [isDeleteFakeTeamsDialogOpen, setIsDeleteFakeTeamsDialogOpen] = useState(false)

    const [isAddingVariant, setIsAddingVariant] = useState<boolean>(false)

    const handleAddNewVariant = (newUrl: string, newId: number) => {
        if (selectedVariantExerciseIndex === null) return;

        const newVariant: ExerciseVariant = {
            _id: "",
            exerciseId: newId,
            url: newUrl
        };

        setExercises(currentExercises => {
            const updatedExercises = [...currentExercises];
            const exerciseToUpdate = updatedExercises[selectedVariantExerciseIndex];
            const updatedVariants = [...(exerciseToUpdate.exercise.variants || []), newVariant];
            exerciseToUpdate.exercise.variants = updatedVariants;
            return updatedExercises;
        });

        setIsAddingVariant(false); // Hide the input field after adding
    };

    const showUnsavedChangesWarningNotification = (incorrectTopicField: string) => {
        // only add a notification if it hasn't already been shown
        if (notificationFlags.current[incorrectTopicField]) return;
        notificationFlags.current[incorrectTopicField] = true;

        let message = "";
        switch (incorrectTopicField) {
            case "name":
                message = "The topic must have a name set";
                break;
            case "studies":
                message = "The topic must have at least one study programme selected";
                break;
            case "exercises":
                message = "The topic must have at least one exercise";
                break;
            case "exercise-editing":
                message = "Save or discard the exercise you are editing first";
                break;
            default:
                return;
        }

        Store.addNotification({
            title: "Warning",
            message: message,
            type: "warning",
            insert: "top",
            container: "top-right",
            dismiss: {
                duration: 5000,
                onScreen: true
            }
        });

        // Reset the flag after the notification has finished dismissing (with a small buffer)
        setTimeout(() => {
            notificationFlags.current[incorrectTopicField] = false;
        }, 5100);
    };

    const createBatchExercisesHandler = () => {
        const lines = batchText.split('\n').map(line => line.trim()).filter(line => line.length > 0)
        const usedIds = new Set(exercises.map(exercise => exercise.exercise.exerciseId))
        const newExercisesBatch: ExerciseListElement[] = []
        let linkedCount = 0
        let skippedCount = 0

        lines.forEach(line => {
            let extractedUrl = line
            if (line.includes("<iframe")) {
                const srcMatch = line.match(/src="([^"]+)"/)
                if (srcMatch && srcMatch[1]) {
                    extractedUrl = srcMatch[1]
                }
            }

            const idMatch = extractedUrl.match(/id=(\d+)$/)
            if (!extractedUrl.includes("embed.grasple.com/exercises") || !idMatch) {
                skippedCount++
                return
            }
            const exerciseId = parseInt(idMatch[1], 10)

            // Already in the topic (or earlier in this batch)
            if (usedIds.has(exerciseId)) {
                skippedCount++
                return
            }
            usedIds.add(exerciseId)

            // The exercise already exists in the system: link it instead of creating a new one
            const existingExercise = topicDataContext.allExercises.find(exercise => exercise.exerciseId === exerciseId)
            if (existingExercise) {
                newExercisesBatch.push({ exercise: { ...existingExercise, isMandatory: false }, incompleteExercise: false })
                linkedCount++
                return
            }

            newExercisesBatch.push({
                exercise: {
                    _id: "",
                    name: "Exercise " + exerciseId.toString(),
                    exerciseId: exerciseId,
                    difficulty: batchDifficulty,
                    url: extractedUrl,
                    numOfAttempts: 1,
                    isMandatory: false
                },
                incompleteExercise: false
            })
        })

        if (newExercisesBatch.length > 0) {
            setExercises(curr => [...newExercisesBatch, ...curr])
        }

        let message = `Added ${newExercisesBatch.length} exercise(s)`
        if (linkedCount > 0) message += ` (${linkedCount} already existed and were linked)`
        if (skippedCount > 0) message += `. Skipped ${skippedCount} line(s) that were invalid or already in the topic`
        Store.addNotification({
            title: skippedCount > 0 ? "Warning" : "Success",
            message: message + ". Remember to save the topic.",
            type: skippedCount > 0 ? "warning" : "success",
            insert: "top",
            container: "top-right",
            dismiss: { duration: 8000, onScreen: true }
        })

        setIsBatchDialogOpen(false)
        setBatchText("")
    }

    const hasOpenSections = editName || changingStudies || changingSubject || exercisesMode !== ""
    const hasUnsavedChanges = hasOpenSections || dirty

    const studiesChangedHandler = (newStudies: Study[]) => {
        setDraftStudies(curr => [...newStudies])
    }

    const showErrorNotification = (message: string) => {
        Store.addNotification({
            title: "Error",
            message: message,
            type: "danger",
            insert: "top",
            container: "top-right",
            dismiss: {
                duration: 0,
                click: true,
                showIcon: true
            }
        })
    }

    /**
     * Adds an exercise that already exists in the system to this topic's (unsaved) exercise list.
     * This is done locally, so exercises that were added but not saved yet are kept.
     */
    const linkExistingExercise = (graspleId: number) => {
        const exercise = topicDataContext.allExercises.find(ex => ex.exerciseId === graspleId)
        if (!exercise) return

        if (exercises.some(ex => ex.exercise.exerciseId === graspleId)) {
            Store.addNotification({
                title: "Warning",
                message: "The topic already contains this exercise",
                type: "warning",
                insert: "top",
                container: "top-right",
                dismiss: { duration: 5000, onScreen: true }
            })
            return
        }

        setExercises(curr => curr.some(ex => ex.exercise.exerciseId === graspleId)
            ? curr
            : [{ exercise: { ...exercise, isMandatory: false }, incompleteExercise: false }, ...curr])
        showSuccessNotification(`Linked exercise #${graspleId} to the topic`)
    }

    const showSuccessNotification = (message: string) => {
        Store.addNotification({
            title: "Success",
            message: message,
            type: "success",
            insert: "top",
            container: "top-right",
            dismiss: {
                duration: 5000,
                onScreen: true
            }
        })
    }

    const editingExerciseHandler = (index: number) => {
        const selectedExerciseId = sortedExercises[index].exercise.exerciseId
        const originalIndex = exercises.findIndex(ex => ex.exercise.exerciseId === selectedExerciseId)

        if (originalIndex === -1) return

        if (editingExerciseIndex > -1) {
            Store.addNotification({
                title: "Warning",
                message: "You must save changes before editing a different exercise",
                type: "warning",
                insert: "top",
                container: "top-right",
                dismiss: {
                    duration: 5000,
                    onScreen: true
                }
            })
        } else {
            setEditingExerciseIndex(curr => originalIndex)
        }
    }
    
    const manageVariantsHandler = (index: number) => {
        const selectedExerciseId = sortedExercises[index].exercise.exerciseId
        const originalIndex = exercises.findIndex(ex => ex.exercise.exerciseId === selectedExerciseId)

        if (originalIndex === -1) return

        setSelectedVariantExerciseIndex(originalIndex)
    }

    const exerciseFinishEditingHandler = (exerciseData: Exercise) => {
        const newExercises = [...exercises]
        newExercises[editingExerciseIndex] = { exercise: exerciseData, incompleteExercise: false }
        setExercises(curr => [...newExercises])
        setEditingExerciseIndex(-1)
    }

    const exerciseAlreadyExistsHandler = (exerciseId: number) => {
        if (exercises.some(exercise => exercise.exercise.exerciseId === exerciseId)) {
            Store.addNotification({
                title: "Warning",
                message: "This exercise already exists in the topic",
                type: "warning",
                insert: "top",
                container: "top-right",
                dismiss: {
                    duration: 5000,
                    onScreen: true
                }
            })
        } else {
            setExistingExerciseGraspleId(exerciseId)
            setIsExistingExerciseDialogOpen(true)
        }
    }

    const variantAlreadyExistsHandler = (variantExerciseId: number) => {
        if (selectedVariantExerciseIndex === null) return
        Store.addNotification({
                title: "Warning",
                message: "This variant already exists in the topic",
                type: "warning",
                insert: "top",
                container: "top-right",
                dismiss: {
                    duration: 5000,
                    onScreen: true
                }
        })
    }

    const reorderMandatoryExercisesHandler = () => {
        setExercisesMode(curr => "reorder")
    }

    const editExerciseVariantsHandler = () => {
        setExercisesMode(curr => "variants")
    }

    const addNewExerciseHandler = () => {
        if (exercises.some(exercise => exercise.incompleteExercise)) {
            Store.addNotification({
            title: "Warning",
            message: "You must complete the current exercise before adding a new one",
            type: "warning",
            insert: "top",
            container: "top-right",
            dismiss: {
                duration: 5000,
                onScreen: true
            }
            })
        } else {
            const newExercise: ExerciseListElement = {
                exercise:{
                    _id: "",
                    name: "",
                    exerciseId: 0,
                    difficulty: "Easy",
                    url: "",
                    numOfAttempts: 1,
                    isMandatory: false
                },
                incompleteExercise: true,
            }
            const newExercises = [newExercise, ...exercises]
            setExercises(curr => [...newExercises])
        }
    }

    const linkExerciseHandler = () => {
        if (exercises.some(exercise => exercise.incompleteExercise)) {
            Store.addNotification({
                title: "Warning",
                message: "You must complete the current exercise before adding a new one",
                type: "warning",
                insert: "top",
                container: "top-right",
                dismiss: {
                    duration: 5000,
                    onScreen: true
                }
            })
        } 
        else {
            setIsLinkDialogOpen(true)
        }
    }

    const sortExercises = () => {
        const incompleteExercises = exercises.filter(ex => ex.incompleteExercise)
        const mandatoryExercises = exercises.filter(ex => !ex.incompleteExercise && ex.exercise.isMandatory)
        const otherExercises = exercises.filter(ex => !ex.incompleteExercise && !ex.exercise.isMandatory)

        const sortedOtherExercises = [...otherExercises].sort((a, b) => {
            const difficultyOrder = ["Easy", "Medium", "Hard"]
            return difficultyOrder.indexOf(a.exercise.difficulty) - difficultyOrder.indexOf(b.exercise.difficulty)
        })

        return [...incompleteExercises, ...mandatoryExercises, ...sortedOtherExercises]
    }

    const handleDeleteExercise = (index: number) => {
        setExerciseToDelete(index)
        setOpenDialog(true)
    }

    const confirmDeleteExercise = () => {
        if (exerciseToDelete > -1) {
            const newExercises = exercises.filter((_, idx) => idx !== exerciseToDelete)
            setExercises([...newExercises])
            setExerciseToDelete(-1)
        }
        setOpenDialog(false)
    }

    const cancelDeleteExercise = () => {
        setExerciseToDelete(-1)
        setOpenDialog(false)
    }

    const discardEditingExerciseHandler = () => {
        setEditingExerciseIndex(-1)
        setExercises(curr => [...curr.filter((exercise, index) => exercise.incompleteExercise === false)])
    }

    const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value
        setSearchInput(value)
        const matches = props.availableGraspleIds.filter(graspleId => 
            graspleId.toString().includes(value)
        )
        setMatchingExercises(matches)
    }

    const handleExerciseSelect = (selectedExerciseGraspleId: number) => {
        linkExistingExercise(selectedExerciseGraspleId)
        setIsLinkDialogOpen(false)
    }

    const addExistingExerciseHandler = () => {
        setEditingExerciseIndex(-1)
        setExercises(curr => [...curr.filter((exercise, index) => exercise.incompleteExercise === false)])
        linkExistingExercise(existingExerciseGraspleId)
        setIsExistingExerciseDialogOpen(false)
    }

    const onDragEnd = (result: DropResult) => {
        if (!result.destination) return

        const items = [...exercises]
        const [reorderedItem] = items.splice(result.source.index, 1)
        items.splice(result.destination.index, 0, reorderedItem)

        setExercises(curr => [...items])
    }

    const createFakeTeamsHandler = () => {
        props.onAddDefaultTeams(newFakeTeamsCount, avgTimePerQuestion)
        setIsFakeTeamsDialogOpen(false)
    }

    const deleteFakeTeamsHandler = () => {
        props.onDeleteDefaultTeams()
        setIsDeleteFakeTeamsDialogOpen(false)
    }

    useEffect(() => {
        const sorted = sortExercises()
        setSortedExercises(curr => [...sorted])
    }, [exercises])

    useEffect(() => {
        const firstIncompleteIndex = sortedExercises.findIndex(exercise => exercise.incompleteExercise)
        if (firstIncompleteIndex !== -1) {
            setEditingExerciseIndex(firstIncompleteIndex)
        }
    }, [sortedExercises])

    useEffect(() => {
        setNewTopicData(prevData => ({
            ...prevData,
            _id: props._id
        }))
    }, [props._id])
    
    useEffect(() => {
        setNewTopicData(prevData => ({
            ...prevData,
            name: props.name
        }))

        setNewName(curr => props.name)

        if (props.name == "") {
            setEditName(curr => true)
        }
    }, [props.name])
    
    useEffect(() => {
        if (studies.length == 0) {
            setNewTopicData(prevData => ({
            ...prevData,
            studies: props.studies
            }))
            setStudies(curr => [...props.studies])

            if (props.studies.length == 0) {
                setChangingStudies(curr => true)
            }}
    }, [props.studies])
    
    useEffect(() => {
        // Never overwrite exercises the lecturer is still editing or that have not been saved yet
        if (exercisesMode !== "" || dirty) return
        if (props.exercises) {
            setNewTopicData(prevData => ({
                ...prevData,
                exercises: props.exercises
            }))
            setExercises(curr => [...props.exercises.map(exercise => ({ exercise, incompleteExercise: false}))])

            if (props.exercises.length == 0) {
                setExercisesMode(curr => "edit")
            }
        }
    }, [props.exercises])

    useEffect(() => {
        setNewFakeTeamsCount(curr => 31 -  (props.defaultTeamsData == undefined ? 0 :props.defaultTeamsData.fakeTeamsCount))
    }, [props.defaultTeamsData])

    useEffect(() => {
        setNewTopicData(prevData => ({
            ...prevData,
            subject: props.subject
        }))
        setSelectedSubject(props.subject)

        // Only enforce selection if creating a fresh topic (no ID and no subject)
        // If it's an existing topic without a subject, let them choose if/when to add one.
        if (!props.subject && props._id === "") {
            setChangingSubject(true)
        }
    }, [props.subject])

    const isSectionOpen = (section: TopicSection): boolean => {
        switch (section) {
            case "name": return editName
            case "studies": return changingStudies
            case "subject": return changingSubject
            case "exercises": return exercisesMode !== ""
        }
    }

    /**
     * Applies the edits of the given sections (those that are open) to the topic data and closes their editors.
     * Returns the resulting topic data, or null if an edit is invalid (a warning is shown and nothing changes).
     */
    const commitSections = (sections: TopicSection[]): Topic | null => {
        const openSections = sections.filter(isSectionOpen)

        if (openSections.includes("name") && newName.trim() === "") {
            showUnsavedChangesWarningNotification("name")
            return null
        }
        if (openSections.includes("studies") && draftStudies.length === 0) {
            showUnsavedChangesWarningNotification("studies")
            return null
        }
        if (openSections.includes("exercises")) {
            if (editingExerciseIndex > -1 || exercises.some(exercise => exercise.incompleteExercise)) {
                showUnsavedChangesWarningNotification("exercise-editing")
                return null
            }
            if (exercises.length === 0) {
                showUnsavedChangesWarningNotification("exercises")
                return null
            }
        }

        const updatedTopic: Topic = { ...newTopicData }
        if (openSections.includes("name")) {
            updatedTopic.name = newName
            setEditName(false)
        }
        if (openSections.includes("studies")) {
            updatedTopic.studies = [...draftStudies]
            setStudies([...draftStudies])
            setChangingStudies(false)
        }
        if (openSections.includes("subject")) {
            updatedTopic.subject = selectedSubject
            setChangingSubject(false)
        }
        if (openSections.includes("exercises")) {
            updatedTopic.exercises = sortExercises().map(exercise => exercise.exercise)
            setExercisesMode("")
            setEditingExerciseIndex(-1)
        }

        setNewTopicData(updatedTopic)
        return updatedTopic
    }

    const sendTopic = async (topic: Topic) => {
        savingRef.current = true
        setSaving(true)
        setDirty(false)
        try {
            await props.onUpdateTopic(topic)
            showSuccessNotification(`The topic "${topic.name}" was saved`)
        } catch (error) {
            // Keep the changes marked as unsaved so the lecturer sees it and can retry
            setDirty(true)
            const reason = error instanceof Error ? error.message : String(error)
            showErrorNotification(`Saving the topic failed: ${reason} Your changes are still shown here; press Save to try again.`)
        } finally {
            savingRef.current = false
            setSaving(false)
        }
    }

    /**
     * Saves the given sections. The topic is sent to the server straight away, unless other sections
     * are still being edited: then it is sent once those are saved as well.
     */
    function saveSectionsHandler(sections: TopicSection[]): void {
        if (savingRef.current) return

        const updatedTopic = commitSections(sections)
        if (updatedTopic === null) return

        if (ALL_SECTIONS.some(section => !sections.includes(section) && isSectionOpen(section))) {
            setDirty(true)
            return
        }

        if (updatedTopic.name.trim() === "" || updatedTopic.studies.length === 0 || updatedTopic.exercises.length === 0) {
            setDirty(true)
            showUnsavedChangesWarningNotification(
                updatedTopic.name.trim() === "" ? "name" : updatedTopic.studies.length === 0 ? "studies" : "exercises"
            )
            return
        }

        sendTopic(updatedTopic)
    }

    function discardExerciseChangesHandler(): void {
        if (exercises.length != 0) {
            setExercisesMode("")
            setEditingExerciseIndex(-1)
            setExercises(curr => [...newTopicData.exercises.map(exercise => ({exercise, incompleteExercise: false}))])
        }
    }
    
    const someDefaultTeamsExist = props.defaultTeamsData != undefined && props.defaultTeamsData.fakeTeamsCount > 0
    const maxDefaultTeamsCountReached = props.defaultTeamsData != undefined && props.defaultTeamsData.fakeTeamsCount >= 31

    return (
        <div className="topic-element">
            <Accordion 
                sx={{ backgroundColor: '#f5f5f5' }}
                expanded={hasUnsavedChanges || saving || manuallyExpanded}
                onChange={(event: React.SyntheticEvent, expanded: boolean) => setManuallyExpanded(curr => expanded)}
                >
                <AccordionSummary
                aria-controls="panel1-content"
                id="panel1-header"
                sx={{ height: '5remis' }}
                >
                    <div>
                        <div className="topic-title">
                            {(newTopicData.name == "" ? "" : newTopicData.name)}
                        </div>
                        <div className="number-of-exercises">Exercises: {exercises.length}</div>
                        {props._id !== "" && (props.defaultTeamsData == undefined || props.defaultTeamsData.totalTeamsCount == 0 ? 
                            <div className="number-of-default-teams">Warning! There are no teams for this topic yet. Consider adding fake teams.</div>
                        :props._id !== "" && props.defaultTeamsData != undefined && props.defaultTeamsData.fakeTeamsCount > 0 ?
                            <div className="number-of-default-teams">{props.defaultTeamsData != undefined ? props.defaultTeamsData.fakeTeamsCount : 0}/{props.defaultTeamsData != undefined ? props.defaultTeamsData.totalTeamsCount : 0} fake teams</div>
                        : null
                        )}

                    </div>
                </AccordionSummary>
                <Divider/>
                <AccordionDetails>
                    <div className="name-section">
                        {!editName ? (
                            <>
                                <div className="name-header topic-header">
                                    Name
                                    <FontAwesomeIcon icon={faPen} size="xs" className="edit-name-icon" style={{marginLeft: "0.5rem"}} onClick={() => setEditName(true)} />
                                </div>
                                <div>
                                    {newTopicData.name} 
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="name-header topic-header">
                                    Name
                                </div>
                                <div>
                                    <TextField 
                                        defaultValue={props.name} 
                                        onChange={(e) => setNewName(e.target.value)} 
                                        variant="outlined" 
                                        size="small" 
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </AccordionDetails>
                {editName && (
                    <AccordionActions>
                        <Button size="small" onClick={() => {
                            if (newTopicData.name != "") {
                                setNewName(newTopicData.name)
                                setEditName(false)
                            }
                        }}>Discard</Button>
                        <Button size="small" onClick={() => saveSectionsHandler(["name"])} variant="contained" disabled={saving}>Save</Button>
                    </AccordionActions>
                )}
                <Divider/>
                <AccordionDetails>
                    <div className="subject-section">
                        {!changingSubject ? (
                            <>
                                <div className="subject-header topic-header">
                                    Subject
                                    <FontAwesomeIcon icon={faPen} size="xs" className="edit-subject-icon" style={{marginLeft: "0.5rem"}} onClick={() => setChangingSubject(true)} />
                                </div>
                                <div>
                                    {newTopicData.subject ? newTopicData.subject.name : "Not Selected"} 
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="subject-header topic-header">
                                    Subject
                                </div>
                                <div>
                                    <Select
                                        value={selectedSubject ? selectedSubject._id : ""} 
                                        onChange={(e: SelectChangeEvent) => {
                                            const selectedId = e.target.value
                                            const subject = props.allSubjects.find(s => s._id === selectedId)
                                            setSelectedSubject(subject)
                                        }}
                                        variant="outlined"
                                        size="small"
                                        displayEmpty
                                        fullWidth
                                    >
                                        <MenuItem value="" disabled>
                                            Select Subject
                                        </MenuItem>
                                        {props.allSubjects.map((subject) => (
                                            <MenuItem key={subject._id} value={subject._id}>
                                                {subject.name}
                                            </MenuItem>
                                        ))}
                                    </Select>
                                </div>
                            </>
                        )}
                    </div>
                </AccordionDetails>
                {changingSubject && (
                    <AccordionActions>
                        <Button size="small" onClick={() => {
                            setSelectedSubject(newTopicData.subject)
                            setChangingSubject(false)
                        }}>Discard</Button>
                        <Button size="small" onClick={() => saveSectionsHandler(["subject"])} variant="contained" disabled={saving}>Save</Button>
                    </AccordionActions>
                )}
                <Divider/>
                <AccordionDetails>
                    <div className="studies-section d-flex align-items-center">
                        {!changingStudies ? (
                            <div>
                                <div className="studies-header topic-header">
                                Study programmes <FontAwesomeIcon icon={faPen} size="xs" className="edit-studies-icon" onClick={() => setChangingStudies(curr => true)}/>
                                </div>
                                <div className="studies-list">
                                    {studies.map((study, index) => (
                                        <div 
                                        key={index}
                                        className="study-element"
                                        data-tooltip-id="study-tooltip"
                                        data-tooltip-content={study.name}
                                    >
                                        {study.abbreviation}
                                    </div>
                                    ))}
                                </div>
                                <Tooltip id="study-tooltip" place="top" style={{zIndex: "9999"}}/>
                            </div>
                        ) : (
                            <StudyEdit studies={studies} onStudiesSelected={studiesChangedHandler}></StudyEdit>
                        )}
                    </div>
                </AccordionDetails>
                {changingStudies && (<AccordionActions>
                    <Button size="small" onClick={() => {if (studies.length != 0) setChangingStudies(false)}}>Discard</Button>
                    <Button size="small" onClick={() => saveSectionsHandler(["studies"])} variant="contained" disabled={saving}>Save</Button>
                </AccordionActions>)}

                <Divider/>

                { props._id != "" &&
                <AccordionDetails>
                    <div className="fake-teams-section">
                        <div className="fake-teams-header topic-header">
                        Fake teams
                        {changingTeams ? (
                            <>
                            <Tooltip id="info-tooltip" place="top" style={{zIndex: "9999"}}/>
                            <FontAwesomeIcon
                                        icon={faCircleInfo}
                                        style={{ color: "#1976D2", marginLeft: "0.5rem" }}
                                        data-tooltip-id="info-tooltip"
                                        data-tooltip-place="right"
                                        data-tooltip-html="Fake teams are artificially created teams that can be used when there aren't enough real teams (classes) that have played with this topic. This makes the race more interesting."
                            />
                            </>
                        )
                        :
                        <FontAwesomeIcon icon={faPen} size="xs" className="edit-studies-icon" onClick={() => setChangingTeams(curr => true)}/>
                        }
                        </div>
                        {props.defaultTeamsData == undefined || props.defaultTeamsData.totalTeamsCount == 0 ?
                            <Typography variant="body2" color="textSecondary" style={{ marginTop: "0.5rem" }}>
                                There are currently no teams in the database for this topic. This will mean the race won't have any competing racers other than the team who's playing.
                            </Typography>
                        :
                        <Typography variant="body2" style={{ marginTop: "0.5rem" }}>
                        There are currently {props.defaultTeamsData != undefined ? props.defaultTeamsData.fakeTeamsCount : 0} {maxDefaultTeamsCountReached ? "(max)" : ""} fake teams in the database for this topic.
                        </Typography>
                        }
                        {changingTeams && props._id != "" && (
                            <div style={{ marginTop: "1rem" }}>
                                {!maxDefaultTeamsCountReached && 
                                    <Button 
                                        variant="outlined" 
                                        size="small" 
                                        onClick={() => setIsFakeTeamsDialogOpen(true)} 
                                        startIcon={<FontAwesomeIcon icon={faPlus} />}
                                        style={{ marginRight: "0.5rem" }}
                                    >
                                        Add Teams
                                    </Button>
                                }
                                {someDefaultTeamsExist && 
                                    <Button 
                                        variant="outlined" 
                                        size="small" 
                                        color="error" 
                                        onClick={() => setIsDeleteFakeTeamsDialogOpen(true)} 
                                        startIcon={<FontAwesomeIcon icon={faTrash} />}
                                    >
                                        Delete Teams
                                    </Button>
                                }
                            </div>
                        )}
                    </div>
                </AccordionDetails>
                }

                <Divider/>
                <AccordionDetails>
                    <div className="exercises-section">
                        <div className="exercises-header topic-header" style={{marginBottom: "0.5rem"}}>
                            Exercises 
                            {exercisesMode != "" ? (
                                <>
                                <Tooltip id="info-tooltip" place="top" style={{zIndex: "9999"}}>
                                </Tooltip>
                                <Tooltip id="add-tooltip" place="top" style={{zIndex: "9999"}}>
                                </Tooltip>
                                <Tooltip id="link-tooltip" place="top" style={{zIndex: "9999"}}>
                                </Tooltip>
                                <Tooltip id="reorder-tooltip" place="top" style={{zIndex: "9999"}}>
                                </Tooltip>
                                <Tooltip id="variant-tooltip" place="top" style={{zIndex: "9999"}}>
                                </Tooltip>
                                <Tooltip id="batch-tooltip" place="top" style={{ zIndex: "9999" }} />
                                <FontAwesomeIcon
                                    icon={faCircleInfo}
                                    style={{ color: "#1976D2", marginLeft: "0.5rem" }}
                                    data-tooltip-id="info-tooltip"
                                    data-tooltip-place="right"
                                    data-tooltip-html="Add new exercises by pressing the + button.<br /> Add an existing exercise by pressing the link icon.<br />Adjust order of mandatory exercises using the reorder icon.<br />Edit/remove individual exercises using the icons on the right."
                                />
                                <FontAwesomeIcon 
                                    icon={faPlus} 
                                    className="add-exercise-icon" 
                                    onClick={() => addNewExerciseHandler()}
                                    data-tooltip-id="add-tooltip"
                                    data-tooltip-place="top"
                                    data-tooltip-html="Add new exercise"
                               />
                                <FontAwesomeIcon 
                                    icon={faLink} 
                                    className="link-exercise-icon" 
                                    onClick={() => linkExerciseHandler()}
                                    data-tooltip-id="link-tooltip"
                                    data-tooltip-place="top"
                                    data-tooltip-html="Add (link) existing exercise"/>
                                <FontAwesomeIcon 
                                    icon={faBarsStaggered} 
                                    className="reorder-exercises-icon" 
                                    onClick={() => reorderMandatoryExercisesHandler()}
                                    data-tooltip-id="reorder-tooltip"
                                    data-tooltip-place="top"
                                    data-tooltip-html="Reorder mandatory exercises"/>
                                <FontAwesomeIcon 
                                    icon={faDice} 
                                    className="variant-exercises-icon" 
                                    onClick={() => editExerciseVariantsHandler()}
                                    data-tooltip-id="variant-tooltip"
                                    data-tooltip-place="top"
                                    data-tooltip-html="Edit exercise variants"/>
                                <FontAwesomeIcon 
                                    icon={faFileImport} 
                                    className="batch-exercise-icon" 
                                    onClick={() => setIsBatchDialogOpen(true)}
                                    data-tooltip-id="batch-tooltip"
                                    data-tooltip-place="top"
                                    data-tooltip-html="Create batch of exercises"
                                />
                                </>
                                
                            ) : (
                                <FontAwesomeIcon icon={faPen} size="xs" className="edit-studies-icon" onClick={() => setExercisesMode(curr => "edit")}/>
                            )}
                        </div>
                        <div className="exercises-list">
                            {/* First case: Default view*/}
                            {exercisesMode !== "reorder" && exercisesMode !== "variants" ? sortedExercises.map((exerciseElement, index) => 
                                (
                                    <div className="d-flex row" key={index}>
                                        <ExerciseElement 
                                            _id={exerciseElement.exercise._id} 
                                            name={exerciseElement.exercise.name} 
                                            exerciseId={exerciseElement.exercise.exerciseId} 
                                            difficulty={exerciseElement.exercise.difficulty} 
                                            url={exerciseElement.exercise.url} 
                                            numOfAttempts={exerciseElement.exercise.numOfAttempts}
                                            beingEdited={editingExerciseIndex == exercises.findIndex(e => e.exercise.exerciseId === exerciseElement.exercise.exerciseId)}
                                            closeNotEditing={editingExerciseIndex > -1}
                                            onFinishEditingExercise={(exerciseData: Exercise) => exerciseFinishEditingHandler(exerciseData)}
                                            onDiscardEditingExercise={() => discardEditingExerciseHandler()}
                                            onExerciseAlreadyExists={(exerciseId: number) => exerciseAlreadyExistsHandler(exerciseId)}
                                            isIndependentElement={false}
                                            isMandatory={exerciseElement.exercise.isMandatory}
                                            currentTopicExerciseIds={exercises.map(exercise => exercise.exercise.exerciseId)}
                                        ></ExerciseElement>
                                        
                                        {/* If edit exercises mode active, sjow the edit and delete icons next to each exercise in the list */}
                                        {exercisesMode === "edit" && (
                                            <div className="d-flex col  m-auto">
                                                <div className="d-flex row">
                                                    <FontAwesomeIcon icon={faPen} size="sm" className="exercise-edit-icon d-flex col m-auto" onClick={() => editingExerciseHandler(index)}/>
                                                    <FontAwesomeIcon icon={faTrash} size="sm" className="exercise-remove-icon d-flex col m-auto" onClick={() => handleDeleteExercise(index)}/>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )) : null
                            }
                            
                            {/* Second case: Reorder mandatory exercises mode */}
                            {exercisesMode === "reorder" ? sortedExercises.map((exerciseElement, index) => 
                             (
                                <>
                                    <div className="reorder-exercises-instructions">
                                        Drag and drop the mandatory exercises in the preferred order you want them to appear in during the game.
                                    </div>
                                    <DragDropContext onDragEnd={onDragEnd}>
                                        <Droppable droppableId="exercises-list">
                                            {(provided) => (
                                                <div
                                                    className="exercises-list"
                                                    {...provided.droppableProps}
                                                    ref={provided.innerRef}
                                                >
                                                    {exercises
                                                        .filter(exerciseElement => exerciseElement.exercise.isMandatory)
                                                        .map((exerciseElement, index) => (
                                                            <Draggable key={exerciseElement.exercise.exerciseId} draggableId={exerciseElement.exercise._id} index={index}>
                                                                {(provided) => (
                                                                    <div
                                                                        ref={provided.innerRef}
                                                                        {...provided.draggableProps}
                                                                        {...provided.dragHandleProps}
                                                                        className="d-flex row"
                                                                    >
                                                                        <ExerciseElement
                                                                            _id={exerciseElement.exercise._id} 
                                                                            name={exerciseElement.exercise.name} 
                                                                            exerciseId={exerciseElement.exercise.exerciseId} 
                                                                            difficulty={exerciseElement.exercise.difficulty} 
                                                                            url={exerciseElement.exercise.url} 
                                                                            numOfAttempts={exerciseElement.exercise.numOfAttempts}
                                                                            beingEdited={editingExerciseIndex == exercises.findIndex(e => e.exercise.exerciseId === exerciseElement.exercise.exerciseId)}
                                                                            closeNotEditing={editingExerciseIndex > -1}
                                                                                                            onFinishEditingExercise={(exerciseData: Exercise) => exerciseFinishEditingHandler(exerciseData)}
                                                                            onDiscardEditingExercise={() => discardEditingExerciseHandler()}
                                                                            onExerciseAlreadyExists={(exerciseId: number) => exerciseAlreadyExistsHandler(exerciseId)}
                                                                            isIndependentElement={false}
                                                                            isMandatory={exerciseElement.exercise.isMandatory}
                                                                            currentTopicExerciseIds={exercises.map(exercise => exercise.exercise.exerciseId)}
                                                                            reordering={true}
                                                                        />
                                                                    </div>
                                                                )}
                                                            </Draggable>
                                                        ))}
                                                    {provided.placeholder}
                                                </div>
                                            )}
                                        </Droppable>
                                    </DragDropContext>
                                </>
                            )) : null
                        }

                        {/* Third case: Edit exercise variants mode */}
                        {exercisesMode === "variants" ? sortedExercises.map((exerciseElement, index) => 
                                (
                                    <div className="d-flex row" key={index}>
                                        <ExerciseElement 
                                            _id={exerciseElement.exercise._id} 
                                            name={exerciseElement.exercise.name} 
                                            exerciseId={exerciseElement.exercise.exerciseId} 
                                            difficulty={exerciseElement.exercise.difficulty} 
                                            url={exerciseElement.exercise.url} 
                                            numOfAttempts={exerciseElement.exercise.numOfAttempts}
                                            beingEdited={editingExerciseIndex == exercises.findIndex(e => e.exercise.exerciseId === exerciseElement.exercise.exerciseId)}
                                            closeNotEditing={editingExerciseIndex > -1}
                                            onFinishEditingExercise={(exerciseData: Exercise) => exerciseFinishEditingHandler(exerciseData)}
                                            onDiscardEditingExercise={() => discardEditingExerciseHandler()}
                                            onExerciseAlreadyExists={(exerciseId: number) => exerciseAlreadyExistsHandler(exerciseId)}
                                            isIndependentElement={false}
                                            isMandatory={exerciseElement.exercise.isMandatory}
                                            currentTopicExerciseIds={exercises.map(exercise => exercise.exercise.exerciseId)}
                                            numberOfVariants={exerciseElement.exercise.variants ? exerciseElement.exercise.variants.length : 0}
                                        ></ExerciseElement>    
                                        
                                        <div 
                                            className="d-flex col  m-auto manage-variants-button"
                                            onClick={() => {
                                                manageVariantsHandler(index)
                                                setIsManageVariantsDialogOpen(true)
                                            }}
                                            >
                                            <div className="d-flex row align-items-center">
                                                 <div className="d-flex col col-1">
                                                    <FontAwesomeIcon icon={faGear} color={getVariantNumberColor(exerciseElement.exercise.variants ? exerciseElement.exercise.variants.length : 0)} />
                                                 </div>
                                                 <div className="d-flex col manage-variants-text">
                                                    Manage
                                                 </div>
                                            </div>
                                        </div>
                                    </div>
                                )) : null
                            }
                        </div>
                    </div>
                </AccordionDetails>
                {exercisesMode != "" && (<AccordionActions>
                    <Button size="small" onClick={() => discardExerciseChangesHandler()}>Discard</Button>
                    <Button size="small" onClick={() => saveSectionsHandler(["exercises"])} variant="contained" disabled={saving}>Save</Button>
                </AccordionActions>)}
            </Accordion>
            <Dialog open={openDialog} onClose={cancelDeleteExercise}>
                    <DialogTitle>Confirm Remove</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            Are you sure you want to remove the exercise {exercises[exerciseToDelete]?.exercise.name} (#{exercises[exerciseToDelete]?.exercise.exerciseId}) from this topic?
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={cancelDeleteExercise} color="primary">
                            Cancel
                        </Button>
                        <Button onClick={confirmDeleteExercise} color="primary">
                            Yes
                        </Button>
                    </DialogActions>
                </Dialog>

                <Dialog open={isLinkDialogOpen} onClose={() => setIsLinkDialogOpen(false)}>
                    <DialogTitle>Link Existing Exercise</DialogTitle>
                    <DialogContent>
                        <TextField
                            autoFocus
                            margin="dense"
                            label="Search by Grasple ID"
                            type="text"
                            fullWidth
                            value={searchInput}
                            onChange={handleSearchInputChange}
                        />
                        { matchingExercises.length === 0 && searchInput.length > 0 ? (
                            <Typography variant="body2" align="left" style={{ marginTop: "0.5rem", marginLeft: "0.1rem", color: "grey" }}>
                                Exercise not found
                            </Typography>
                        ) : (
                            <List>
                                {matchingExercises.map((graspleId, index) => (
                                    <ListItem className="grasple-id-list-item" key={index} onClick={() => handleExerciseSelect(graspleId)}>
                                        <ListItemText primary={`#${graspleId}`} />
                                    </ListItem>
                                ))}
                            </List>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setIsLinkDialogOpen(false)}>Close</Button>
                    </DialogActions>
                </Dialog>

            <Dialog open={isExistingExerciseDialogOpen} onClose={() => setIsExistingExerciseDialogOpen(false)}>
                <DialogTitle>Link Existing Exercise</DialogTitle>
                <DialogContent>
                    {`The exercise with Grasple ID #${existingExerciseGraspleId} already exists in the system. Do you want to import the metadata for this exercise?`}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setIsExistingExerciseDialogOpen(false)} color="primary">Cancel</Button>
                    <Button onClick={() => addExistingExerciseHandler()} color="primary">Yes</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={isBatchDialogOpen} onClose={() => setIsBatchDialogOpen(false)} fullWidth maxWidth="sm">
                <DialogTitle>Create a Batch of Exercises</DialogTitle>
                <DialogContent sx={{ overflow: 'hidden' }}>
                    <Typography variant="body2" color="textSecondary" style={{ marginBottom: "1.5rem" }}>
                        Paste one or more iframe codes (each on a new line). The system will automatically extract the URL and exercise ID from each iframe. Indicate the difficulty of the exercises (same difficulty per batch) and click "Create" to add the exercises.
                    </Typography>
                    
                    <TextField
                        select
                        label="Select Difficulty"
                        value={batchDifficulty}
                        onChange={e => setBatchDifficulty(e.target.value)}
                        variant="outlined"
                        fullWidth
                        >
                        <MenuItem value="Easy">Easy</MenuItem>
                        <MenuItem value="Medium">Medium</MenuItem>
                        <MenuItem value="Hard">Hard</MenuItem>
                    </TextField>
                    <TextField 
                        label="Paste iframe codes (one per line)" 
                        placeholder={`e.g. \n<iframe ...></iframe> \n<iframe ...></iframe>`}
                        multiline
                        rows={8}
                        value={batchText}
                        onChange={(e) => setBatchText(e.target.value)}
                        variant="outlined"
                        fullWidth
                        style={{ marginTop: "1rem" }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setIsBatchDialogOpen(false)}>Cancel</Button>
                    <Button onClick={createBatchExercisesHandler} variant="contained">Create</Button>
                </DialogActions>
            </Dialog>
            
            <Dialog open={isFakeTeamsDialogOpen} onClose={() => setIsFakeTeamsDialogOpen(false)} fullWidth maxWidth="sm">
                <DialogTitle>Create Fake Teams</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" color="textSecondary" style={{ marginBottom: "1.5rem" }}>
                        There can be a maximum of 31 fake teams in the database. You can add {props.defaultTeamsData != undefined ? 31 - props.defaultTeamsData.fakeTeamsCount : 31} more
                    </Typography>
                    <TextField
                    label="Number of Teams"
                    type="number"
                    fullWidth
                    margin="dense"
                    defaultValue={31 - (props.defaultTeamsData != undefined ? props.defaultTeamsData.fakeTeamsCount : 0)}
                    inputProps={{
                        min: 1,
                        max: props.defaultTeamsData != undefined ? 31 - props.defaultTeamsData.fakeTeamsCount : 31
                    }}
                    value={newFakeTeamsCount}
                    onChange={e => setNewFakeTeamsCount(Math.min(Number(e.target.value), props.defaultTeamsData != undefined ? 31 - props.defaultTeamsData.fakeTeamsCount : 31))}
                    />
                    <TextField
                    label="Average Time (seconds per question)"
                    type="number"
                    fullWidth
                    margin="dense"
                    value={avgTimePerQuestion}
                    onChange={e => setAvgTimePerQuestion(Number(e.target.value))}
                    helperText="e.g. 60 is roughly the average for a topic like Eigenvalues and Eigenvectors"
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setIsFakeTeamsDialogOpen(false)}>Cancel</Button>
                    <Button onClick={() => createFakeTeamsHandler()} variant="contained">Create</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={isDeleteFakeTeamsDialogOpen} onClose={() => setIsDeleteFakeTeamsDialogOpen(false)} fullWidth maxWidth="sm">
                <DialogTitle>Delete Fake Teams</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                    Are you sure you want to delete the fake teams from the database? This will leave <b>{props.defaultTeamsData ? props.defaultTeamsData.totalTeamsCount - props.defaultTeamsData.fakeTeamsCount : 0}</b> teams for this topic.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setIsDeleteFakeTeamsDialogOpen(false)}>Cancel</Button>
                    <Button onClick={deleteFakeTeamsHandler} variant="contained" color="primary">Delete</Button>
                </DialogActions>
            </Dialog>

            <Dialog
                open={isManageVariantsDialogOpen}
                onClose={() => {
                    setIsManageVariantsDialogOpen(false)
                    setIsAddingVariant(false)
                }}
                fullWidth
                maxWidth="lg"
            >
                <DialogTitle>Manage Variants</DialogTitle>
                <DialogContent>
                    {selectedVariantExerciseIndex !== null && (
                        <>
                            <Typography variant="subtitle1" gutterBottom>
                                {exercises[selectedVariantExerciseIndex]?.exercise.name} (#{exercises[selectedVariantExerciseIndex]?.exercise.exerciseId})
                            </Typography>
                            <List>
                                {(exercises[selectedVariantExerciseIndex]?.exercise.variants ?? []).length === 0 && !isAddingVariant && (
                                    <Typography variant="body2" color="textSecondary">No variants yet.</Typography>
                                )}
                                {(exercises[selectedVariantExerciseIndex]?.exercise.variants ?? []).map((variant: any, vIdx: number) => (
                                    <ListItem
                                        button
                                        component="a"
                                        href={variant.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        key={vIdx}
                                        secondaryAction={vIdx > 0 && (
                                            <Button
                                                color="error"
                                                size="small"
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    // Remove variant
                                                    setExercises(curr => {
                                                        const updated = [...curr]
                                                        if (selectedVariantExerciseIndex === null) return updated;
                                                        const variants = [...(updated[selectedVariantExerciseIndex].exercise.variants ?? [])]
                                                        variants.splice(vIdx, 1)
                                                        updated[selectedVariantExerciseIndex].exercise.variants = variants
                                                        return updated
                                                    })
                                                    props.onDeleteVariant(exercises[selectedVariantExerciseIndex]?.exercise._id || "", variant.exerciseId);
                                                }}
                                            >
                                                Delete
                                            </Button>)
                                        }
                                    >
                                        <ListItemText primary={`${vIdx + 1}: #${variant.exerciseId}`}/>
                                    </ListItem>
                                ))}
                            </List>

                            {isAddingVariant ? (
                                <div style={{ padding: "8px 16px" }}>
                                     <ExerciseURLInput
                                        autoFocus={true}
                                        url=""
                                        onURLValueChange={handleAddNewVariant}
                                        onExerciseAlreadyExists={variantAlreadyExistsHandler}
                                        currentTopicExerciseIds={exercises.flatMap(ex => [
                                            ex.exercise.exerciseId,
                                            ...(ex.exercise.variants?.map(v => v.exerciseId) || [])
                                        ])}
                                    />
                                </div>
                            ) : (
                                <Button
                                    variant="outlined"
                                    size="small"
                                    sx={{ mt: 0.5, ml: "16px" }}
                                    onClick={() => setIsAddingVariant(true)}
                                >
                                    <FontAwesomeIcon icon={faPlus} style={{marginRight: "0.5rem"}}/>
                                    Add Variant
                                </Button>
                            )}
                        </>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button variant="contained" onClick={() => {
                        setIsManageVariantsDialogOpen(false)
                        setIsAddingVariant(false)
                    }}>Close</Button>
                </DialogActions>
            </Dialog>

            <Snackbar
                open={hasUnsavedChanges || saving}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                message={saving ? "Saving..."
                    : hasOpenSections ? "You have unsaved changes."
                    : dirty ? "Your changes have not been saved yet."
                    : "Saved"}
                action={
                    <Button color="primary" size="medium" onClick={() => saveSectionsHandler(ALL_SECTIONS)} disabled={saving}>
                        Save
                    </Button>
                }
            />
        </div>
    )
}

export default TopicElement