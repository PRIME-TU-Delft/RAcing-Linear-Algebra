import { motion } from "framer-motion";
import React, { useContext, useEffect, useState } from "react";
import VehicleImage from "../../VehicleImage/VehicleImage";
import { formatRacePositionText, getColorForRaceLap, getZIndexValues } from "../../RaceService";
import { RacePathContext } from "../../../../contexts/RacePathContext";
import { RaceDataContext } from "../../../../contexts/RaceDataContext";
import { ScoreContext } from "../../../../contexts/ScoreContext";
import { getRacePathSizeAndOffsetMargins } from "../../../Game/GameService";
import { ScoreAtTime, useTrackOffset } from "../../RaceMotion/useTrackOffset";

interface Props {
    racePosition: number
    lapsCompleted: number
    scoreAt: ScoreAtTime    // displayed score of the playing team over time
    path: string
    isOnMinimap: boolean
}

function MainVehicle(props: Props) {
    const raceData = useContext(RaceDataContext)
    const scores = useContext(ScoreContext)
    const offsetDistance = useTrackOffset(props.scoreAt, scores.totalPoints)

    const [dimensions, setDimensions] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
    });

    const [racePathSizing, setRacePathSizing] = useState(getRacePathSizeAndOffsetMargins(dimensions.width, dimensions.height));
    const DESIRED_SIZE = "2.5vw";
    const desiredMinimapSize = "2.5vw"
    const FONT_SIZE = "1vw";
    const scaleX = 1920 / (props.isOnMinimap ? racePathSizing.width : dimensions.width);
    const scaleY = 1080 / (props.isOnMinimap ? racePathSizing.height : dimensions.height);
    const [ratio, setRatio] = useState(scaleX / scaleY);

    useEffect(() => {
        const handleResize = () => {
            const width = window.innerWidth;
            const height = window.innerHeight;
            setDimensions({ width, height });
            setRacePathSizing(getRacePathSizeAndOffsetMargins(width, height));

            const newScaleX = 1920 / (props.isOnMinimap ? racePathSizing.width : width);
            const newScaleY = 1080 / (props.isOnMinimap ? racePathSizing.height : height);
            setRatio(newScaleX / newScaleY);
        };

        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    useEffect(() => {
        setRacePathSizing(getRacePathSizeAndOffsetMargins(dimensions.width, dimensions.height));
    }, [dimensions]);
    
    return(
        <div>
            {/* Displays the main vehicle, representing the team currently playing */}
            {raceData.theme == "Train" && <motion.div
                data-testid={"main-vehicle"}
                className="main-vehicle"
                style={{ 
                    offsetPath: `path("${props.path}")`,
                    offsetDistance: offsetDistance,
                    zIndex: 999999
                }}
            >
                <div className={props.isOnMinimap ? "minimap-main-vehicle-text" : "main-vehicle-position-number main-vehicle-text"} style={{zIndex: getZIndexValues().mainVehicle + 20}}>{formatRacePositionText(props.racePosition + 1)}</div>
                <div className={props.isOnMinimap ? "minimap-vehicle-image-container rounded-circle" : "vehicle-image-container rounded-circle"} style={
                    { 
                        borderColor: getColorForRaceLap(props.lapsCompleted),
                    }}>
                    <VehicleImage 
                        theme={raceData.theme} 
                        colors={{
                            mainColor: "#0021A7",
                            highlightColor: "#F8B700"
                        }} />
                </div>
            </motion.div>}

            {raceData.theme == "Boat" && !props.isOnMinimap &&
            <svg className="svg-path" viewBox="0 0 1920 1080" preserveAspectRatio="none" style={{zIndex: 99999}}>
                <foreignObject x="0" y="0" 
                    width={1920} 
                    height={1080}
                    style={{ overflow: 'visible' }}
                    >
                     <motion.div
                        data-testid={"main-vehicle"}
                        className="main-vehicle"
                        style={{ 
                            offsetPath: `path("${props.path}")`,
                            offsetDistance: offsetDistance,
                            zIndex: 999999
                        }}
                    >
                        <div className={props.isOnMinimap ? "minimap-main-vehicle-text" : "main-vehicle-position-number main-vehicle-text"} style={
                            {
                                zIndex: getZIndexValues().mainVehicle + 100,
                                // marginTop: `${distinctHeight / 1.5}px`,
                                // marginLeft: `${distinctWidth / 1.5}px`,
                                fontSize: `calc(${FONT_SIZE} * ${scaleY})`,
                                transform: `scaleX(${ratio})`
                            }}>{formatRacePositionText(props.racePosition + 1)}</div>
                        <div className={props.isOnMinimap ? "minimap-vehicle-image-container rounded-circle" : "vehicle-image-container rounded-circle"} style={
                            { 
                                borderColor: getColorForRaceLap(props.lapsCompleted),
                                width: `calc(${DESIRED_SIZE} * ${scaleX})`,
                                height: `calc(${DESIRED_SIZE} * ${scaleY})`,

                            }}>
                            <VehicleImage 
                                theme={raceData.theme} 
                                colors={{
                                    mainColor: "#0021A7",
                                    highlightColor: "#F8B700"
                                }} />
                        </div>
                    </motion.div>
                </foreignObject>
            </svg>
            }

            {raceData.theme == "Boat" && props.isOnMinimap &&
            <svg 
                className="minimap-svg-path" 
                viewBox="0 0 1920 1080" 
                preserveAspectRatio="xMidYMid meet"
                style={{
                        width: racePathSizing.width,
                        height: racePathSizing.height,
                        marginLeft: racePathSizing.offsetX,
                        marginTop: racePathSizing.offsetY,
                        zIndex: 99999
                    }}>
                <path
                    d={props.path}
                    fill={"none"}
                />
                <foreignObject x="0" y="0" 
                    width={1920} 
                    height={1080}
                    style={{ overflow: 'visible', zIndex: 99999 }}
                    >
                     <motion.div
                        data-testid={"main-vehicle"}
                        className="main-vehicle"
                        style={{ 
                            offsetPath: `path("${props.path}")`,
                            offsetDistance: offsetDistance,
                            zIndex: 999999
                        }}
                    >
                        <div className={props.isOnMinimap ? "minimap-main-vehicle-text" : "main-vehicle-position-number main-vehicle-text"} style={
                            {
                                zIndex: getZIndexValues().mainVehicle + 20,
                                marginTop: `calc(-${desiredMinimapSize})`,
                                marginLeft: `calc(${desiredMinimapSize} * 2)`,
                                fontSize: `calc(${FONT_SIZE} * ${scaleY})`,
                                transform: `scaleX(${ratio})`,
                            }}>{formatRacePositionText(props.racePosition + 1)}</div>
                        <div className={props.isOnMinimap ? "minimap-vehicle-image-container rounded-circle" : "vehicle-image-container rounded-circle"} style={
                            { 
                                borderColor: getColorForRaceLap(props.lapsCompleted),
                                width: `calc(${desiredMinimapSize} * ${scaleX})`,
                                height: `calc(${desiredMinimapSize} * ${scaleY})`,
                                offsetAnchor: 'center center',
                                zIndex: 9999
                            }}>
                            <VehicleImage 
                                theme={raceData.theme} 
                                colors={{
                                    mainColor: "#0021A7",
                                    highlightColor: "#F8B700"
                                }} />
                        </div>
                    </motion.div>
                </foreignObject>
            </svg>
            }
        </div>
    )
}

export default MainVehicle