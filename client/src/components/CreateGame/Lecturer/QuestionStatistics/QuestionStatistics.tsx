import React, { useEffect, useRef, useState } from "react";
import Typography from "@mui/material/Typography";
import socket from "../../../../socket";
import "./QuestionStatistics.css";

interface Statistic {
  question: {
    _id: string;
    exerciseId: number;
    url: string;
    difficulty: string;
    numOfAttempts: number;
    name: string;
    __v: number;
  };
  correctlyAnswered: number;
  incorrectlyAnswered: number;
}

interface Props {
  onContinue: () => void;
}

const calculateAccuracy = (stat: Statistic) => {
  const total = stat.correctlyAnswered + stat.incorrectlyAnswered;
  if (total === 0) return 0;
  return (stat.correctlyAnswered / total) * 100;
};

const accuracyClass = (accuracy: number) => {
  if (accuracy >= 75) return "accuracy-high";
  if (accuracy >= 50) return "accuracy-medium";
  return "accuracy-low";
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function QuestionStatistics(props: Props) {
  const [statistics, setStatistics] = useState<Statistic[]>([]);
  const [statisticsReceived, setStatisticsReceived] = useState<boolean>(false);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    socket.on("statistics", (data: string) => {
      const parsedStatistics: Statistic[] = JSON.parse(data);
      setStatistics(parsedStatistics);
      setStatisticsReceived(true);
    });
    // Request the statistics only after the listener is registered, so the response is not missed
    socket.emit("getLecturerStatistics");
    return () => {
      socket.off("statistics");
    };
  }, []);

  // Highlight the exercise currently in view in the overview
  useEffect(() => {
    if (statistics.length === 0 || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveId((visible[0].target as HTMLElement).dataset.id ?? null);
        }
      },
      { rootMargin: "-30% 0px -60% 0px" }
    );
    cardRefs.current.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [statistics]);

  // Marking an exercise as reviewed collapses it; unmarking expands it again
  const toggleReviewed = (id: string) => {
    const collapsing = !reviewed.has(id);
    setReviewed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (collapsing) {
      // Keep the collapsed header in view so the next exercise follows directly below it
      requestAnimationFrame(() =>
        cardRefs.current.get(id)?.scrollIntoView?.({ behavior: "smooth", block: "nearest" })
      );
    }
  };

  const scrollToExercise = (id: string) => {
    cardRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="question-statistics-page">
      <div className="statistics-header">
        <div className="question-statistics-title">Question Statistics</div>
        <div className="question-statistics-continue" onClick={() => props.onContinue()}>
          Continue
        </div>
      </div>

      {statisticsReceived && statistics.length === 0 && (
        <Typography variant="h6" component="div" sx={{ textAlign: "center", mt: 4 }}>
          No questions were attempted this round.
        </Typography>
      )}

      {statistics.length > 0 && (
        <div className="statistics-layout">
          <aside className="statistics-overview">
            <div className="overview-header">Overview</div>
            <div className="overview-row overview-columns">
              <span>#</span>
              <span>Exercise</span>
              <span>Difficulty</span>
              <span className="overview-accuracy">Acc.</span>
              <span className="overview-wrong">Wrong</span>
              <span></span>
            </div>
            <div className="overview-list">
              {statistics.map((stat, index) => {
                const id = stat.question._id;
                const accuracy = calculateAccuracy(stat);
                return (
                  <div
                    key={id}
                    className={
                      "overview-row" +
                      (reviewed.has(id) ? " reviewed" : "") +
                      (activeId === id ? " active" : "")
                    }
                    onClick={() => scrollToExercise(id)}
                    data-testid={`overview-row-${id}`}
                  >
                    <span className="overview-index">{index + 1}</span>
                    <span className="overview-name">{stat.question.name}</span>
                    <span className="overview-difficulty">{capitalize(stat.question.difficulty)}</span>
                    <span className={`overview-accuracy ${accuracyClass(accuracy)}`}>
                      {accuracy.toFixed(0)}%
                    </span>
                    <span className="overview-wrong" title="Wrong attempts">
                      {stat.incorrectlyAnswered}
                    </span>
                    <span className="overview-check">{reviewed.has(id) ? "✓" : ""}</span>
                  </div>
                );
              })}
            </div>
          </aside>

          <div className="statistics-exercises">
            {statistics.map((stat, index) => {
              const id = stat.question._id;
              const isReviewed = reviewed.has(id);
              const accuracy = calculateAccuracy(stat);
              return (
                <div
                  key={id}
                  data-id={id}
                  ref={(element) => {
                    if (element) cardRefs.current.set(id, element);
                    else cardRefs.current.delete(id);
                  }}
                  className={"exercise-card" + (isReviewed ? " reviewed" : "")}
                >
                  <div className="exercise-card-header">
                    <div className="exercise-card-name">
                      <span className="exercise-card-index">{index + 1}.</span>
                      {stat.question.name}
                    </div>
                    <div className="exercise-card-stats">
                      <div className="exercise-card-stat">
                        <span className="stat-label">Difficulty</span>
                        <span>{capitalize(stat.question.difficulty)}</span>
                      </div>
                      <div className="exercise-card-stat">
                        <span className="stat-label">Accuracy</span>
                        <span className={accuracyClass(accuracy)}>{accuracy.toFixed(2)}%</span>
                      </div>
                      <div className="exercise-card-stat">
                        <span className="stat-label">Wrong attempts</span>
                        <span>{stat.incorrectlyAnswered}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={"review-button" + (isReviewed ? " reviewed" : "")}
                      onClick={() => toggleReviewed(id)}
                    >
                      {isReviewed ? "✓ Reviewed" : "Mark reviewed"}
                    </button>
                  </div>
                  {!isReviewed && (
                    <div className="exercise-card-frame">
                      <iframe
                        src={stat.question.url}
                        title={`Question ${index + 1}`}
                        loading="lazy"
                        frameBorder="0"
                        allow="fullscreen"
                      ></iframe>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default QuestionStatistics;
