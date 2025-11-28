const timeInput = document.getElementById('time-input');
const startBtn = document.getElementById('start-btn');
const manualStartBtn = document.getElementById('manual-start-btn');
const manualStopBtn = document.getElementById('manual-stop-btn');
const timedModeBtn = document.getElementById('timed-mode-btn');
const manualModeBtn = document.getElementById('manual-mode-btn');
const timedControls = document.getElementById('timed-controls');
const manualControls = document.getElementById('manual-controls');
const videoElement = document.getElementById('video');
const statusElement = document.getElementById('status');
const stressLevelElement = document.getElementById('stress-level');
const countdownElement = document.getElementById('countdown');
const sessionTimerElement = document.getElementById('session-timer');
const sessionTimeElement = document.getElementById('session-time');
const showResultBtn = document.getElementById('show-result-btn');

let stream;
let interval;
let countdownInterval;
let sessionInterval;
let totalTime;
let frameCount = 0;
let countdownTime;
let sessionStartTime;
let sessionId = Date.now().toString();
let isManualMode = false;
let isDetectionActive = false;
let websocket;

function connectWebSocket() {
  websocket = new WebSocket('ws://localhost:8080/ws');
  
  websocket.onopen = function(event) {
    console.log('WebSocket connected');
  };
  
  websocket.onmessage = function(event) {
    const data = JSON.parse(event.data);
    console.log('WebSocket message received:', data);
    
    if (data.faceDetected) {
      drawFaceRectangle(data.faceRegion);
      updateStressLevel(data.stressLevel, data.emotion);
      statusElement.textContent = `Emosi terdeteksi: ${data.emotion}, Tingkat stres: ${data.stressLevel}%`;
    } else {
      statusElement.textContent = data.error || "Wajah tidak terdeteksi, mohon cek posisi kamera.";
    }
  };
  
  websocket.onclose = function(event) {
    console.log('WebSocket disconnected');
    
    setTimeout(connectWebSocket, 3000);
  };
  
  websocket.onerror = function(error) {
    console.error('WebSocket error:', error);
  };
}

timedModeBtn.addEventListener('click', function() {
  isManualMode = false;
  timedControls.classList.remove('hidden');
  manualControls.classList.add('hidden');
  sessionTimerElement.classList.add('hidden');
  countdownElement.classList.remove('hidden');
  
  timedModeBtn.classList.remove('bg-gray-400');
  timedModeBtn.classList.add('bg-blue-600');
  manualModeBtn.classList.remove('bg-blue-600');
  manualModeBtn.classList.add('bg-gray-400');
});

manualModeBtn.addEventListener('click', function() {
  isManualMode = true;
  timedControls.classList.add('hidden');
  manualControls.classList.remove('hidden');
  sessionTimerElement.classList.remove('hidden');
  countdownElement.classList.add('hidden');
  
  manualModeBtn.classList.remove('bg-gray-400');
  manualModeBtn.classList.add('bg-blue-600');
  timedModeBtn.classList.remove('bg-blue-600');
  timedModeBtn.classList.add('bg-gray-400');
});

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: true,
    });
    videoElement.srcObject = stream;
  } catch (err) {
    console.error("Error accessing the camera", err);
    statusElement.textContent = "Gagal mengakses kamera.";
  }
}

function stopCamera() {
  if (stream) {
    let tracks = stream.getTracks();
    tracks.forEach(track => track.stop());
    videoElement.srcObject = null;
  }
}

async function sendFrameToBackendWebSocket(dataUrl) {
  if (websocket && websocket.readyState === WebSocket.OPEN) {
    const data = {
      type: 'frame',
      image: dataUrl,
      sessionId: sessionId,
      timestamp: Date.now()
    };
    websocket.send(JSON.stringify(data));
  }
}

async function sendFrameToBackend(dataUrl) {
  if (websocket && websocket.readyState === WebSocket.OPEN) {
    sendFrameToBackendWebSocket(dataUrl);
    return;
  }
  
  try {
    console.log("Using HTTP fallback...");
    
    const formData = new FormData();
    formData.append('image', dataUrl);
    formData.append('sessionId', sessionId);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    
    const apiResponse = await fetch('http://localhost:8080/api/deteksi-emosi', {
      method: 'POST',
      body: formData,
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);

    if (!apiResponse.ok) {
      const errorText = await apiResponse.text();
      console.error(`Server returned error ${apiResponse.status}: ${errorText}`);
      throw new Error(`HTTP error! Status: ${apiResponse.status}`);
    }

    const data = await apiResponse.json();
    console.log("API response:", data);
    
    if (data.faceDetected) {
      drawFaceRectangle(data.faceRegion);
      updateStressLevel(data.stressLevel, data.emotion);
      statusElement.textContent = `Emosi terdeteksi: ${data.emotion}, Tingkat stres: ${data.stressLevel}%`;
    } else {
      statusElement.textContent = data.error || "Wajah tidak terdeteksi, mohon cek posisi kamera.";
    }
  } catch (error) {
    console.error('Error sending frame to backend:', error);
    statusElement.textContent = "Kesalahan saat memproses data: " + error.message;
  }
}

function drawFaceRectangle(region) {
  const canvas = document.createElement('canvas');
  canvas.width = videoElement.videoWidth;
  canvas.height = videoElement.videoHeight;
  const context = canvas.getContext('2d');
  
  context.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
  
  context.strokeStyle = '#00FF00';
  context.lineWidth = 3;
  context.strokeRect(region.x, region.y, region.width, region.height);
  
  const dataURL = canvas.toDataURL('image/png');
  const tempImg = document.createElement('img');
  tempImg.src = dataURL;
  tempImg.style.width = '100%';
  tempImg.style.height = 'auto';
  tempImg.style.border = '2px solid #ccc';
  tempImg.style.borderRadius = '8px';
  
  const videoParent = videoElement.parentNode;
  videoParent.insertBefore(tempImg, videoElement);
  videoElement.style.display = 'none';
  
  setTimeout(() => {
    tempImg.remove();
    videoElement.style.display = 'block';
  }, 200);
}

function updateStressLevel(stressLevel, emotion) {
  stressLevelElement.textContent = `Tingkat Stres: ${stressLevel} (${emotion})`;

  if (stressLevel >= 80) {
    stressLevelElement.classList.remove('text-green-600', 'text-yellow-600');
    stressLevelElement.classList.add('text-red-600');
  } else if (stressLevel >= 50) {
    stressLevelElement.classList.remove('text-green-600', 'text-red-600');
    stressLevelElement.classList.add('text-yellow-600');
  } else {
    stressLevelElement.classList.remove('text-yellow-600', 'text-red-600');
    stressLevelElement.classList.add('text-green-600');
  }

  localStorage.setItem('currentSessionId', sessionId);
}

async function captureAndAnalyze() {
  if (!isDetectionActive) return;
  
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.width = videoElement.videoWidth;
  canvas.height = videoElement.videoHeight;
  context.drawImage(videoElement, 0, 0, canvas.width, canvas.height);

  const frame = canvas.toDataURL('image/jpeg');
  sendFrameToBackend(frame);

  frameCount++;
}

function updateCountdown() {
  const minutes = Math.floor(countdownTime / 60);
  const seconds = countdownTime % 60;
  countdownElement.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  countdownTime--;

  if (countdownTime < 0) {
    clearInterval(countdownInterval);
  }
}

function updateSessionTimer() {
  const elapsed = Math.floor((Date.now() - sessionStartTime) / 1000);
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  sessionTimeElement.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function startDetection() {
  totalTime = parseInt(timeInput.value) * 1000;
  if (isNaN(totalTime) || totalTime <= 0) {
    statusElement.textContent = "Waktu input tidak valid.";
    return;
  }

  isDetectionActive = true;
  countdownTime = totalTime / 1000;
  countdownInterval = setInterval(updateCountdown, 1000);

  statusElement.textContent = `Kamera aktif selama ${totalTime / 1000} detik.`;
  startCamera();
  interval = setInterval(captureAndAnalyze, 1000);

  setTimeout(() => {
    stopDetection();
    statusElement.textContent = "Proses selesai! Mengalihkan ke halaman laporan...";
    
    setTimeout(() => {
      window.location.href = 'ReportPage.html';
    }, 1500);
  }, totalTime);
}

function startManualDetection() {
  isDetectionActive = true;
  sessionStartTime = Date.now();
  sessionId = Date.now().toString();
  
  statusElement.textContent = "Deteksi manual dimulai...";
  startCamera();
  interval = setInterval(captureAndAnalyze, 1000);
  sessionInterval = setInterval(updateSessionTimer, 1000);
  
  manualStartBtn.disabled = true;
  manualStopBtn.disabled = false;
}

function stopManualDetection() {
  stopDetection();
  statusElement.textContent = "Deteksi manual dihentikan. Mengalihkan ke halaman laporan...";
  showResultBtn.classList.remove('hidden');
  
  manualStartBtn.disabled = false;
  manualStopBtn.disabled = true;

  setTimeout(() => {
    window.location.href = 'ReportPage.html';
  }, 1500);
}

function stopDetection() {
  isDetectionActive = false;
  if (interval) {
    clearInterval(interval);
    interval = null;
  }
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  if (sessionInterval) {
    clearInterval(sessionInterval);
    sessionInterval = null;
  }
  stopCamera();
}

startBtn.addEventListener('click', startDetection);
manualStartBtn.addEventListener('click', startManualDetection);
manualStopBtn.addEventListener('click', stopManualDetection);

connectWebSocket();

window.addEventListener('beforeunload', function() {
  stopDetection();
  if (websocket) {
    websocket.close();
  }
});