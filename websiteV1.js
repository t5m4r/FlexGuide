    const SERVICE_UUID =
      "12345678-1234-1234-1234-1234567890ab";

    const CHARACTERISTIC_UUID =
      "abcdefab-1234-1234-1234-abcdefabcdef";

    const decoder = new TextDecoder();
    const connectedDevices = {};
    const FORM_ACCURACY_DEGREES_TO_ZERO = 20;
    const EXERCISES = {
      squat: {
        name: "Squat",
        targetMin: 70,
        targetMax: 115,
        cautionMin: 60,
        cautionMax: 125,
        targetDescription: "Target knee flexion: 70°–115°",
        restPositionCue: "Stand tall or begin your squat with control.",
        lowPositionCue: "Bend a little more into your squat.",
        targetPositionCue: "Good knee depth for this squat.",
        highPositionCue: "Ease back slightly from this squat depth.",
        limitPositionCue: "Reduce the depth to stay within the target range.",
        repTrigger: 70,
        repReset: 60,
        paceMinSeconds: 3,
        paceMaxSeconds: 4.5,
        paceEvent: "rep begins",
        paceUnit: "per rep"
      },
      highKnees: {
        name: "High knees",
        targetMin: 80,
        targetMax: 110,
        cautionMin: 70,
        cautionMax: 120,
        targetDescription: "Target at the top of each lift: 80°–110°",
        restPositionCue: "Drive your knee up toward hip height.",
        lowPositionCue: "Lift the knee a little higher.",
        targetPositionCue: "Good knee height.",
        highPositionCue: "Lower the knee slightly.",
        limitPositionCue: "Reduce the lift and stay within a comfortable range.",
        repTrigger: 80,
        repReset: 70,
        paceMinSeconds: 1,
        paceMaxSeconds: 1.4,
        paceEvent: "raise of this knee",
        paceUnit: "between raises on this knee"
      },
      lunge: {
        name: "Lunge",
        targetMin: 80,
        targetMax: 110,
        cautionMin: 70,
        cautionMax: 120,
        targetDescription: "Target front-knee flexion: 80°–110°",
        restPositionCue: "Stand tall or step into your lunge with control.",
        lowPositionCue: "Bend the front knee a little more.",
        targetPositionCue: "Good front-knee depth.",
        highPositionCue: "Ease back slightly from this lunge depth.",
        limitPositionCue: "Reduce the depth to stay within the target range.",
        repTrigger: 80,
        repReset: 70,
        paceMinSeconds: 3,
        paceMaxSeconds: 4.5,
        paceEvent: "rep begins",
        paceUnit: "per rep"
      }
    };
    let selectedExercise = EXERCISES.squat;
    let repsPerSet = 10;
    let totalReps = 0;
    let completedSets = 0;
    let maximumKneeFlexion = null;
    let totalRepPeakFlexion = 0;
    let paceIntervalTotalSeconds = 0;
    let paceIntervalCount = 0;
    let lastSetAccuracy = null;
    let repsInSet = 0;
    let currentSet = 1;
    let repIsArmed = false;
    let repIsActive = false;
    let repPeakFlexion = 0;
    let setAccuracyTotal = 0;
    let setAccuracyRepCount = 0;
    let lastFlexion = null;
    let lastRepStartedAt = null;
    let restEndsAt = null;
    let restTimerInterval = null;
    let currentBendingRotation = 0;
    let kneeAngularVelocity = 0;
    let targetBendingRotation = 0;
    let kneeSpringFrequency = 10;
    let kneeInputSource = "simulation";
    let kneeAnimationFrame = null;
    let lastKneeFrameTime = 0;
    let idealKneeAnimationFrame = null;
    let idealCycleStartTime = null;
    let idealBaseFlexion = 0;
    let idealAwaitingRepStart = false;

    async function connectSensor(sensorId) {
      if (connectedDevices[sensorId]) {
        return;
      }

      const connectButton = document.getElementById(
        sensorId === "THIGH" ? "connectThighButton" : "connectShinButton"
      );
      connectButton.disabled = true;
      let device = null;

      try {
        device = await navigator.bluetooth.requestDevice({
          filters: [{ services: [SERVICE_UUID] }]
        });

        const alreadyConnectedSensor = Object.keys(connectedDevices).find(
          id => connectedDevices[id].id === device.id
        );
        if (alreadyConnectedSensor) {
          connectButton.disabled = false;
          document.getElementById("status").textContent =
            "This module is already connected as " +
            alreadyConnectedSensor.toLowerCase();
          return;
        }

        document.getElementById("status").textContent =
          "Connecting to " + device.name;

        const server = await device.gatt.connect();

        const service =
          await server.getPrimaryService(SERVICE_UUID);

        const characteristic =
          await service.getCharacteristic(CHARACTERISTIC_UUID);

        await characteristic.startNotifications();
        connectedDevices[sensorId] = device;
        device.addEventListener("gattserverdisconnected", () => {
          delete connectedDevices[sensorId];
          connectButton.disabled = false;
          document.getElementById("disconnectButton").disabled =
            Object.keys(connectedDevices).length === 0;
          document.getElementById("status").textContent =
            "Disconnected: " + device.name;
        });
        document.getElementById("disconnectButton").disabled = false;

        characteristic.addEventListener(
          "characteristicvaluechanged",
          event => {
            const message = decoder.decode(
              event.target.value
            );

            const data = JSON.parse(message);
            const angle = data.angle;

            if (Number.isFinite(angle)) {
              document.getElementById(sensorId).textContent =
                angle.toFixed(2) + "°";
              updateKneeAngle();
            }

            document.getElementById("status").textContent =
              "Connected: " + device.name + " (" + sensorId.toLowerCase() + ")";
          }
        );

      } catch (error) {
        delete connectedDevices[sensorId];
        if (device && device.gatt.connected) {
          device.gatt.disconnect();
        }
        connectButton.disabled = false;
        document.getElementById("disconnectButton").disabled =
          Object.keys(connectedDevices).length === 0;
        document.getElementById("status").textContent =
          "Error: " + error.message;
      }
    }

    function disconnectSensors() {
      Object.keys(connectedDevices).forEach(sensorId => {
        const device = connectedDevices[sensorId];
        if (device.gatt.connected) {
          device.gatt.disconnect();
        }
      });
    }

    function toggleSensorDiagnostics(visible) {
      document.getElementById("sensorColumn").hidden = !visible;
      document.getElementById("dashboard").classList.toggle(
        "sensors-hidden",
        !visible
      );
      document.getElementById("sensorDiagnosticsToggle").checked = visible;
      document.getElementById("windowDropdown").open = false;
    }

    function setSimulatedKneeAngle(value) {
      if (restEndsAt !== null) {
        return;
      }

      const knee = Number(value);
      if (!Number.isFinite(knee)) {
        return;
      }

      kneeInputSource = "simulation";
      applyKneeAngle(knee);
      document.getElementById("simulationValue").textContent =
        knee.toFixed(0) + "°";
    }

    function selectExercise(exerciseId) {
      const exercise = EXERCISES[exerciseId];
      if (!exercise) {
        return;
      }

      selectedExercise = exercise;
      document.getElementById("exerciseRange").textContent =
        exercise.targetDescription;
      document.getElementById("paceGoal").textContent =
        "Pace target: " + exercise.paceMinSeconds.toFixed(1) + "–" +
          exercise.paceMaxSeconds.toFixed(1) + " sec " + exercise.paceUnit;
      updateIdealMovement();
      updateWorkoutMenuSummary();
      resetWorkoutTracking();

      const knee = parseFloat(document.getElementById("KNEE").textContent);
      if (Number.isFinite(knee)) {
        updateAngleStatus(Math.abs(knee));
      }
    }

    function closeExerciseMenuOnMouseLeave(menu) {
      if (menu.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }

    function changeRepGoal(value) {
      const newGoal = Number(value);
      if (![5, 8, 10, 12, 15].includes(newGoal)) {
        return;
      }

      repsPerSet = newGoal;
      updateWorkoutMenuSummary();
      updateWorkoutProgress();
      if (restEndsAt === null && repsInSet >= repsPerSet) {
        startSetRest();
      }
    }

    function updateWorkoutMenuSummary() {
      document.getElementById("workoutMenuSummary").textContent =
        selectedExercise.name + " · " + repsPerSet + " reps";
    }

    function resetWorkoutTracking() {
      if (restTimerInterval !== null) {
        clearInterval(restTimerInterval);
        restTimerInterval = null;
      }

      totalReps = 0;
      completedSets = 0;
      maximumKneeFlexion = null;
      totalRepPeakFlexion = 0;
      paceIntervalTotalSeconds = 0;
      paceIntervalCount = 0;
      lastSetAccuracy = null;
      repsInSet = 0;
      currentSet = 1;
      repIsArmed = false;
      repIsActive = false;
      repPeakFlexion = 0;
      setAccuracyTotal = 0;
      setAccuracyRepCount = 0;
      lastFlexion = null;
      lastRepStartedAt = null;
      idealAwaitingRepStart = false;
      restEndsAt = null;
      document.getElementById("repGoal").disabled = false;
      document.getElementById("kneeSimulation").disabled = false;
      document.getElementById("paceFeedback").hidden = false;
      document.getElementById("paceFeedback").textContent =
        "Pace feedback starts after the next " +
        selectedExercise.paceEvent + ".";
      document.getElementById("setAccuracy").hidden = true;
      document.getElementById("setAccuracy").textContent = "";
      updateWorkoutProgress();
      updateDataPanel();
      updateIdealMovement();
    }

    function updateDataPanel() {
      document.getElementById("dataMaxFlexion").textContent =
        maximumKneeFlexion === null
          ? "Not recorded"
          : maximumKneeFlexion.toFixed(1) + "°";
      document.getElementById("dataAveragePeak").textContent =
        totalReps === 0
          ? "Not recorded"
          : (totalRepPeakFlexion / totalReps).toFixed(1) + "°";
      document.getElementById("dataTotalReps").textContent =
        String(totalReps);
      document.getElementById("dataCompletedSets").textContent =
        String(completedSets);
      document.getElementById("dataAveragePace").textContent =
        paceIntervalCount === 0
          ? "Not recorded"
          : (paceIntervalTotalSeconds / paceIntervalCount).toFixed(1) +
            " sec " + selectedExercise.paceUnit;
      document.getElementById("dataLastAccuracy").textContent =
        lastSetAccuracy === null
          ? "Not recorded"
          : lastSetAccuracy + "%";
    }

    function updateWorkoutProgress() {
      document.getElementById("repCount").textContent = String(totalReps);
      const progress = repsInSet + " / " + repsPerSet + " reps";
      document.getElementById("setProgress").textContent =
        "Set " + currentSet +
        (restEndsAt !== null ? " complete · " : " · ") + progress;
    }

    function trackRepetition(flexion) {
      lastFlexion = flexion;
      if (restEndsAt !== null) {
        return;
      }

      if (!repIsArmed) {
        if (flexion <= selectedExercise.repReset) {
          repIsArmed = true;
        }
        return;
      }

      if (!repIsActive && flexion >= selectedExercise.repTrigger) {
        repIsActive = true;
        repPeakFlexion = flexion;
        idealAwaitingRepStart = false;
        updateIdealMovement();
        const startedAt = Date.now();
        if (lastRepStartedAt === null) {
          document.getElementById("paceFeedback").textContent =
            "Pace feedback starts after the next " +
            selectedExercise.paceEvent + ".";
        } else {
          const intervalSeconds = (startedAt - lastRepStartedAt) / 1000;
          const intervalLabel = intervalSeconds.toFixed(1) + " sec";
          paceIntervalTotalSeconds += intervalSeconds;
          paceIntervalCount += 1;
          let feedback;
          if (intervalSeconds < selectedExercise.paceMinSeconds) {
            feedback = "Too fast — slow down (" + intervalLabel + ").";
          } else if (intervalSeconds > selectedExercise.paceMaxSeconds) {
            feedback = "Too slow — speed up (" + intervalLabel + ").";
          } else {
            feedback = "Good pace — " + intervalLabel + " " +
              selectedExercise.paceUnit + ".";
          }
          document.getElementById("paceFeedback").textContent = feedback;
          updateDataPanel();
        }
        lastRepStartedAt = startedAt;
      } else if (repIsActive) {
        repPeakFlexion = Math.max(repPeakFlexion, flexion);
        if (flexion <= selectedExercise.repReset) {
          repIsActive = false;
          idealAwaitingRepStart = true;
          pauseIdealMovement();
          drawIdealKneeVisualization(currentBendingRotation);
          completeRepetition();
        }
      }
    }

    function completeRepetition() {
      setAccuracyTotal += calculateRepFormAccuracy(repPeakFlexion);
      setAccuracyRepCount += 1;
      totalRepPeakFlexion += repPeakFlexion;
      totalReps += 1;
      repsInSet += 1;
      updateWorkoutProgress();
      updateDataPanel();
      if (repsInSet >= repsPerSet) {
        startSetRest();
      }
    }

    function calculateRepFormAccuracy(peakFlexion) {
      const deviation = peakFlexion < selectedExercise.targetMin
        ? selectedExercise.targetMin - peakFlexion
        : peakFlexion > selectedExercise.targetMax
          ? peakFlexion - selectedExercise.targetMax
          : 0;
      return Math.round(Math.max(
        0,
        100 * (1 - deviation / FORM_ACCURACY_DEGREES_TO_ZERO)
      ));
    }

    function startSetRest() {
      restEndsAt = Date.now() + 60 * 1000;
      completedSets += 1;
      lastSetAccuracy = Math.round(
        setAccuracyTotal / setAccuracyRepCount
      );
      repIsArmed = false;
      repIsActive = false;
      idealAwaitingRepStart = true;
      document.getElementById("repGoal").disabled = true;
      document.getElementById("kneeSimulation").disabled = true;
      document.getElementById("paceFeedback").hidden = true;
      document.getElementById("positionFeedback").dataset.state = "rest";
      document.getElementById("setAccuracy").textContent =
        "Set form accuracy: " + lastSetAccuracy + "% (" +
        setAccuracyRepCount + " reps)";
      document.getElementById("setAccuracy").hidden = false;
      updateDataPanel();
      pauseIdealMovement();
      if (kneeInputSource === "simulation") {
        pauseKneeVisualization();
      }
      updateWorkoutProgress();
      updateRestCountdown();
      restTimerInterval = window.setInterval(updateRestCountdown, 250);
    }

    function updateRestCountdown() {
      if (restEndsAt === null) {
        return;
      }

      const remainingSeconds = Math.max(
        0,
        Math.ceil((restEndsAt - Date.now()) / 1000)
      );
      const minutes = Math.floor(remainingSeconds / 60);
      const seconds = remainingSeconds % 60;
      const timeRemaining =
        (minutes < 10 ? "0" : "") + minutes + ":" +
        (seconds < 10 ? "0" : "") + seconds;
      document.getElementById("positionFeedback").textContent =
        "Wait " + timeRemaining + " till next set.";

      if (remainingSeconds === 0) {
        clearInterval(restTimerInterval);
        restTimerInterval = null;
        restEndsAt = null;
        repsInSet = 0;
        currentSet += 1;
        setAccuracyTotal = 0;
        setAccuracyRepCount = 0;
        lastRepStartedAt = null;
        repIsArmed = lastFlexion !== null &&
          lastFlexion <= selectedExercise.repReset;
        document.getElementById("repGoal").disabled = false;
        document.getElementById("kneeSimulation").disabled = false;
        document.getElementById("paceFeedback").hidden = false;
        document.getElementById("setAccuracy").hidden = true;
        document.getElementById("setAccuracy").textContent = "";
        document.getElementById("paceFeedback").textContent =
          "Rest complete. Start the next set when ready.";
        if (lastFlexion !== null) {
          updateAngleStatus(lastFlexion);
        }
        updateWorkoutProgress();
        updateDataPanel();
        updateIdealMovement();
      }
    }

    function setKneeVisualization(knee) {
      const nextBendingRotation = Math.min(135, Math.abs(knee));
      const targetChange = Math.abs(
        nextBendingRotation - targetBendingRotation
      );
      targetBendingRotation = nextBendingRotation;
      kneeSpringFrequency = 8 + Math.min(targetChange, 40) * 0.15;
      const visualAngle = Number.isFinite(knee)
        ? knee.toFixed(0) + "°"
        : "--°";

      document.getElementById("visualAngleLabel").textContent = visualAngle;
      document.getElementById("simulationValue").textContent = visualAngle;

      const slider = document.getElementById("kneeSimulation");
      if (knee >= -180 && knee <= 180) {
        slider.value = String(Math.round(knee));
      }

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        if (kneeAnimationFrame !== null) {
          cancelAnimationFrame(kneeAnimationFrame);
          kneeAnimationFrame = null;
        }
        currentBendingRotation = targetBendingRotation;
        kneeAngularVelocity = 0;
        drawKneeVisualization(currentBendingRotation);
        if (idealAwaitingRepStart && restEndsAt === null) {
          drawIdealKneeVisualization(currentBendingRotation);
        }
        return;
      }

      if (kneeAnimationFrame === null) {
        lastKneeFrameTime = 0;
        kneeAnimationFrame = requestAnimationFrame(animateKneeVisualization);
      }
    }

    function animateKneeVisualization(timestamp) {
      if (lastKneeFrameTime === 0) {
        lastKneeFrameTime = timestamp;
      }

      const elapsed = Math.min((timestamp - lastKneeFrameTime) / 1000, 0.05);
      lastKneeFrameTime = timestamp;
      const displacement = currentBendingRotation - targetBendingRotation;
      const springCoefficient =
        kneeAngularVelocity + kneeSpringFrequency * displacement;
      const decay = Math.exp(-kneeSpringFrequency * elapsed);
      const nextDisplacement =
        (displacement + springCoefficient * elapsed) * decay;
      kneeAngularVelocity =
        (kneeAngularVelocity -
          kneeSpringFrequency * springCoefficient * elapsed) * decay;
      const nextPosition = targetBendingRotation + nextDisplacement;
      currentBendingRotation = Math.max(0, Math.min(135, nextPosition));
      if (currentBendingRotation !== nextPosition) {
        kneeAngularVelocity = 0;
      }
      const remainingDisplacement =
        currentBendingRotation - targetBendingRotation;

      if (
        Math.abs(remainingDisplacement) < 0.05 &&
        Math.abs(kneeAngularVelocity) < 0.5
      ) {
        currentBendingRotation = targetBendingRotation;
        kneeAngularVelocity = 0;
        drawKneeVisualization(currentBendingRotation);
        if (idealAwaitingRepStart && restEndsAt === null) {
          drawIdealKneeVisualization(currentBendingRotation);
        }
        kneeAnimationFrame = null;
        lastKneeFrameTime = 0;
        return;
      }

      drawKneeVisualization(currentBendingRotation);
      if (idealAwaitingRepStart && restEndsAt === null) {
        drawIdealKneeVisualization(currentBendingRotation);
      }
      kneeAnimationFrame = requestAnimationFrame(animateKneeVisualization);
    }

    function pauseKneeVisualization() {
      if (kneeAnimationFrame !== null) {
        cancelAnimationFrame(kneeAnimationFrame);
        kneeAnimationFrame = null;
      }
      targetBendingRotation = currentBendingRotation;
      kneeAngularVelocity = 0;
      lastKneeFrameTime = 0;
    }

    function pauseIdealMovement() {
      if (idealKneeAnimationFrame !== null) {
        cancelAnimationFrame(idealKneeAnimationFrame);
        idealKneeAnimationFrame = null;
      }
      idealCycleStartTime = null;
    }

    function drawKneeVisualization(bendingRotation) {
      const visualJointAngle = 180 - bendingRotation;
      const arcRadians = (Math.PI * visualJointAngle) / 180;
      const arcX = 150 - Math.sin(arcRadians) * 40;
      const arcY = 190 - Math.cos(arcRadians) * 40;

      document.getElementById("thighSegment").setAttribute(
        "transform",
        "rotate(" + bendingRotation + " 150 190)"
      );
      document.getElementById("kneeAngleArc").setAttribute(
        "d",
        "M 150 150 A 40 40 0 0 0 " +
          arcX + " " + arcY
      );
    }

    function updateIdealMovement() {
      const idealPeakFlexion = Math.min(
        135,
        (selectedExercise.targetMin + selectedExercise.targetMax) / 2
      );
      idealBaseFlexion = Math.min(idealPeakFlexion, currentBendingRotation);
      const cycleSeconds =
        (selectedExercise.paceMinSeconds + selectedExercise.paceMaxSeconds) / 2;
      document.getElementById("idealMotionLabel").textContent =
        "Ideal range: " + selectedExercise.targetMin + "°–" +
        selectedExercise.targetMax + "° · " + cycleSeconds.toFixed(1) +
        " sec " + selectedExercise.paceUnit;
      idealCycleStartTime = null;
      if (restEndsAt !== null) {
        return;
      }

      drawIdealKneeVisualization(idealBaseFlexion);
      if (idealAwaitingRepStart) {
        return;
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        if (idealKneeAnimationFrame !== null) {
          cancelAnimationFrame(idealKneeAnimationFrame);
          idealKneeAnimationFrame = null;
        }
      } else if (idealKneeAnimationFrame === null) {
        idealKneeAnimationFrame = requestAnimationFrame(animateIdealKnee);
      }
    }

    function animateIdealKnee(timestamp) {
      idealKneeAnimationFrame = null;
      if (restEndsAt !== null) {
        return;
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        drawIdealKneeVisualization(idealBaseFlexion);
        idealCycleStartTime = null;
        return;
      }

      if (idealCycleStartTime === null) {
        idealCycleStartTime = timestamp;
      }
      const cycleDuration =
        (selectedExercise.paceMinSeconds + selectedExercise.paceMaxSeconds) *
        500;
      const cycleProgress =
        ((timestamp - idealCycleStartTime) % cycleDuration) / cycleDuration;
      const idealPeakFlexion = Math.min(
        135,
        (selectedExercise.targetMin + selectedExercise.targetMax) / 2
      );
      const bendingRotation =
        idealBaseFlexion +
        (idealPeakFlexion - idealBaseFlexion) *
          Math.sin(Math.PI * cycleProgress);
      drawIdealKneeVisualization(bendingRotation);
      idealKneeAnimationFrame = requestAnimationFrame(animateIdealKnee);
    }

    function drawIdealKneeVisualization(bendingRotation) {
      const visualJointAngle = 180 - bendingRotation;
      const arcRadians = (Math.PI * visualJointAngle) / 180;
      const arcX = 150 - Math.sin(arcRadians) * 40;
      const arcY = 190 - Math.cos(arcRadians) * 40;

      document.getElementById("idealThighSegment").setAttribute(
        "transform",
        "rotate(" + bendingRotation + " 150 190)"
      );
      document.getElementById("idealAngleArc").setAttribute(
        "d",
        "M 150 150 A 40 40 0 0 0 " + arcX + " " + arcY
      );
    }

    function applyKneeAngle(knee) {
      document.getElementById("KNEE").textContent =
        knee.toFixed(2) + "°";
      setKneeVisualization(knee);

      const angleDifference = Math.abs(knee);
      if (
        maximumKneeFlexion === null ||
        angleDifference > maximumKneeFlexion
      ) {
        maximumKneeFlexion = angleDifference;
        updateDataPanel();
      }
      updateAngleStatus(angleDifference);
      trackRepetition(angleDifference);
    }

    function updateAngleStatus(angleDifference) {
      const body = document.body;
      const positionFeedback =
        document.getElementById("positionFeedback");
      let feedback;
      let feedbackState;
      body.classList.remove(
        "angle-green",
        "angle-yellow",
        "angle-red",
        "angle-neutral"
      );

      if (
        angleDifference >= selectedExercise.targetMin &&
        angleDifference <= selectedExercise.targetMax
      ) {
        body.classList.add("angle-green");
        feedback = selectedExercise.targetPositionCue;
        feedbackState = "good";
      } else if (angleDifference < selectedExercise.cautionMin) {
        body.classList.add("angle-neutral");
        feedback = selectedExercise.restPositionCue;
        feedbackState = "neutral";
      } else if (angleDifference < selectedExercise.targetMin) {
        body.classList.add("angle-yellow");
        feedback = selectedExercise.lowPositionCue;
        feedbackState = "adjust";
      } else if (angleDifference <= selectedExercise.cautionMax) {
        body.classList.add("angle-yellow");
        feedback = selectedExercise.highPositionCue;
        feedbackState = "adjust";
      } else {
        body.classList.add("angle-red");
        feedback = selectedExercise.limitPositionCue;
        feedbackState = "limit";
      }

      if (restEndsAt === null) {
        positionFeedback.textContent = feedback;
        positionFeedback.dataset.state = feedbackState;
      }
    }

    function updateKneeAngle() {
      const thigh = parseFloat(
        document.getElementById("THIGH").textContent
      );

      const shin = parseFloat(
        document.getElementById("SHIN").textContent
      );

      if (Number.isFinite(thigh) &&
          Number.isFinite(shin)) {

        const knee = thigh - shin;
        kneeInputSource = "sensor";
        applyKneeAngle(knee);
      }
    }

    toggleSensorDiagnostics(false);
    selectExercise(document.getElementById("exerciseSelect").value);
    setKneeVisualization(Number(document.getElementById("kneeSimulation").value));
