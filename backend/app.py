import os
import cv2
import numpy as np
import base64
import json
from io import BytesIO
from PIL import Image
import tensorflow as tf
from tensorflow import keras
from fastapi import FastAPI, Request, Form, File, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import uvicorn
import asyncio
from typing import List

model_path = '../moodDetection.keras'
emotion_model = keras.models.load_model(model_path)

emotion_labels = ['angry', 'fear', 'happy', 'neutral', 'sad', 'surprise', 'disgust']

face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5500", "http://localhost:5500"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

sessions = {}

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)
        print(f"WebSocket connected. Total connections: {len(self.active_connections)}")

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)
        print(f"WebSocket disconnected. Total connections: {len(self.active_connections)}")

    async def send_personal_message(self, message: str, websocket: WebSocket):
        try:
            await websocket.send_text(message)
        except Exception as e:
            print(f"Error sending message: {e}")
            self.disconnect(websocket)

manager = ConnectionManager()

def process_emotion_detection(image_data: str, session_id: str = "default"):
    try:
        if image_data and "base64" in image_data:
            base64_data = image_data.split(',')[1]
            image_bytes = base64.b64decode(base64_data)
            
            img = Image.open(BytesIO(image_bytes))
            img_array = np.array(img)
            
            if len(img_array.shape) > 2 and img_array.shape[2] == 3:
                gray = cv2.cvtColor(img_array, cv2.COLOR_RGB2GRAY)
            else:
                gray = img_array
            
            faces = face_cascade.detectMultiScale(gray, 1.3, 5)
            
            if len(faces) > 0:
                (x, y, w, h) = faces[0]
                
                face_roi = gray[y:y+h, x:x+w]
                
                resized_face = cv2.resize(face_roi, (48, 48))
                normalized_face = resized_face / 255.0
                reshaped_face = normalized_face.reshape(1, 48, 48, 1)
                
                prediction = emotion_model.predict(reshaped_face)
                emotion_idx = np.argmax(prediction[0])
                emotion = emotion_labels[emotion_idx]
                confidence = float(prediction[0][emotion_idx])
                
                stress_mapping = {
                    'angry': 85, 'fear': 70, 'sad': 75, 
                    'surprise': 50, 'disgust': 50, 'neutral': 30, 'happy': 15
                }
                
                stress_level = stress_mapping.get(emotion, 50)
                
                if session_id not in sessions:
                    sessions[session_id] = {
                        "emotions": [],
                        "stress_levels": []
                    }
                
                sessions[session_id]["emotions"].append(emotion)
                sessions[session_id]["stress_levels"].append(stress_level)
                
                return {
                    "emotion": emotion,
                    "confidence": confidence,
                    "stressLevel": stress_level,
                    "faceDetected": True,
                    "faceRegion": {"x": int(x), "y": int(y), "width": int(w), "height": int(h)}
                }
            else:
                return {
                    "emotion": "unknown",
                    "confidence": 0,
                    "stressLevel": 0,
                    "faceDetected": False,
                    "error": "No face detected"
                }
        else:
            return {"error": "Invalid image data", "faceDetected": False}
    except Exception as e:
        print(f"Error processing emotion detection: {str(e)}")
        return {"error": f"Processing error: {str(e)}", "faceDetected": False}

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            message = json.loads(data)
            
            print(f"Received WebSocket message: {message.get('type', 'unknown')}")
            
            if message.get("type") == "frame":
                image_data = message.get("image")
                session_id = message.get("sessionId", "default")
                
                result = process_emotion_detection(image_data, session_id)
                
                await manager.send_personal_message(json.dumps(result), websocket)
                
            elif message.get("type") == "ping":
                await manager.send_personal_message(json.dumps({"type": "pong"}), websocket)
                
    except WebSocketDisconnect:
        manager.disconnect(websocket)
        print("Client disconnected from WebSocket")
    except Exception as e:
        print(f"WebSocket error: {str(e)}")
        manager.disconnect(websocket)

@app.post("/api/deteksi-emosi")
async def detect_emotion(request: Request):
    try:
        form = await request.form()
        image_data = form.get("image")
        session_id = form.get("sessionId", "default")
        
        print(f"HTTP: Received request with sessionId: {session_id}")
        print(f"HTTP: Image data received: {bool(image_data)}")
        
        result = process_emotion_detection(image_data, session_id)
        
    except Exception as e:
        print(f"HTTP: Request handling error: {str(e)}")
        import traceback
        traceback.print_exc()
        result = {"error": f"Server error: {str(e)}", "faceDetected": False}
    
    response = JSONResponse(content=result)
    response.headers["Access-Control-Allow-Origin"] = "http://127.0.0.1:5500"
    response.headers["Access-Control-Allow-Credentials"] = "true"
    return response

@app.get("/api/session-report/{session_id}")
async def session_report(session_id: str):
    if session_id not in sessions:
        return JSONResponse(content={"error": "Session not found"}, status_code=404)
    
    session_data = sessions[session_id]
    
    if session_data["emotions"]:
        emotion_counts = {}
        for emotion in session_data["emotions"]:
            if emotion in emotion_counts:
                emotion_counts[emotion] += 1
            else:
                emotion_counts[emotion] = 1
        
        dominant_emotion = max(emotion_counts, key=emotion_counts.get)
        
        avg_stress = sum(session_data["stress_levels"]) / len(session_data["stress_levels"])
        
        min_stress = min(session_data["stress_levels"])
        max_stress = max(session_data["stress_levels"])
        
        result = {
            "dominantEmotion": dominant_emotion,
            "emotionCounts": emotion_counts,
            "averageStressLevel": round(avg_stress, 2),
            "minStressLevel": min_stress,
            "maxStressLevel": max_stress,
            "totalFrames": len(session_data["emotions"])
        }
    else:
        result = {
            "error": "No data in session"
        }
    
    return JSONResponse(content=result)

@app.get("/api/websocket-status")
async def websocket_status():
    return {
        "status": "WebSocket server running",
        "active_connections": len(manager.active_connections),
        "endpoint": "/ws"
    }

if __name__ == "__main__":
    print("Starting server with WebSocket support...")
    print("WebSocket endpoint: ws://127.0.0.1:8080/ws")
    print("HTTP endpoint: http://127.0.0.1:8080/api/deteksi-emosi")
    uvicorn.run("app:app", host="127.0.0.1", port=8080, reload=True)