from fastapi import FastAPI, APIRouter, WebSocket, WebSocketDisconnect, UploadFile, File, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone
import json
import asyncio
from emergentintegrations.llm.chat import LlmChat, UserMessage
from emergentintegrations.llm.openai import OpenAISpeechToText
import tempfile
import aiofiles

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# WebSocket connection manager
class ConnectionManager:
    def __init__(self):
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, project_id: str):
        await websocket.accept()
        if project_id not in self.active_connections:
            self.active_connections[project_id] = []
        self.active_connections[project_id].append(websocket)

    def disconnect(self, websocket: WebSocket, project_id: str):
        if project_id in self.active_connections:
            self.active_connections[project_id].remove(websocket)
            if not self.active_connections[project_id]:
                del self.active_connections[project_id]

    async def broadcast(self, message: dict, project_id: str):
        if project_id in self.active_connections:
            for connection in self.active_connections[project_id]:
                try:
                    await connection.send_json(message)
                except Exception as e:
                    logger.error(f"Error broadcasting: {e}")

manager = ConnectionManager()

# Pydantic Models
class ProjectContext(BaseModel):
    problem_statement: str = ""
    tech_stack: List[str] = []
    goals: List[str] = []
    constraints: List[str] = []
    current_blockers: List[str] = []

class Project(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    context: ProjectContext = Field(default_factory=ProjectContext)
    mode: str = "brainstorm"  # brainstorm, code, debug
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class ProjectCreate(BaseModel):
    name: str
    context: Optional[ProjectContext] = None

class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    context: Optional[ProjectContext] = None
    mode: Optional[str] = None

class Transcript(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    project_id: str
    text: str
    speaker: str = "Team"
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class TranscriptCreate(BaseModel):
    project_id: str
    text: str
    speaker: Optional[str] = "Team"

class Suggestion(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    project_id: str
    content: str
    suggestion_type: str  # insight, action, warning, idea
    status: str = "pending"  # pending, accepted, dismissed
    priority: str = "medium"  # low, medium, high
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class SuggestionCreate(BaseModel):
    project_id: str
    content: str
    suggestion_type: str
    priority: Optional[str] = "medium"

class SuggestionUpdate(BaseModel):
    status: Optional[str] = None

class Task(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    project_id: str
    title: str
    description: str = ""
    status: str = "pending"  # pending, in_progress, completed
    priority: str = "medium"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class TaskCreate(BaseModel):
    project_id: str
    title: str
    description: Optional[str] = ""
    priority: Optional[str] = "medium"

class TaskUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    priority: Optional[str] = None

class Milestone(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    project_id: str
    title: str
    target_time: Optional[str] = None
    completed: bool = False

class MilestoneCreate(BaseModel):
    project_id: str
    title: str
    target_time: Optional[str] = None

class MilestoneUpdate(BaseModel):
    title: Optional[str] = None
    target_time: Optional[str] = None
    completed: Optional[bool] = None

# AI Service
class AIService:
    def __init__(self):
        self.api_key = os.environ.get('EMERGENT_LLM_KEY')
        self.stt = OpenAISpeechToText(api_key=self.api_key) if self.api_key else None
    
    def get_chat(self, session_id: str, mode: str = "brainstorm") -> LlmChat:
        system_messages = {
            "brainstorm": """You are HackMate AI, a senior hackathon teammate with expertise in rapid prototyping and MVP development. 
You're helping a team during a hackathon. Analyze their discussion and provide:
- Concise, actionable suggestions
- Architecture decisions and tech recommendations
- Identify gaps, risks, or inefficiencies
- Help resolve debates by providing pros/cons
Keep responses brief and high-impact. Format suggestions as clear action items.""",
            "code": """You are HackMate AI, a senior developer helping during a hackathon.
Focus on:
- Code snippets and implementation guidance
- API suggestions and library recommendations
- Debugging hints and optimization tips
- Architecture patterns for rapid development
Keep code examples concise and production-ready.""",
            "debug": """You are HackMate AI, a debugging expert helping during a hackathon.
Focus on:
- Identifying potential bugs and errors
- Suggesting fixes and workarounds
- Performance optimization tips
- Error handling improvements
Be systematic and methodical in your analysis."""
        }
        
        chat = LlmChat(
            api_key=self.api_key,
            session_id=session_id,
            system_message=system_messages.get(mode, system_messages["brainstorm"])
        ).with_model("openai", "gpt-5.2")
        
        return chat
    
    async def transcribe_audio(self, audio_data: bytes, file_ext: str = "webm") -> str:
        if not self.stt:
            raise HTTPException(status_code=500, detail="Speech-to-text service not configured")
        
        with tempfile.NamedTemporaryFile(suffix=f".{file_ext}", delete=False) as temp_file:
            temp_file.write(audio_data)
            temp_path = temp_file.name
        
        try:
            with open(temp_path, "rb") as audio_file:
                response = await self.stt.transcribe(
                    file=audio_file,
                    model="whisper-1",
                    response_format="json",
                    language="en"
                )
            return response.text
        finally:
            os.unlink(temp_path)
    
    async def analyze_and_suggest(self, project_id: str, transcript_text: str, context: ProjectContext, mode: str) -> Optional[Dict]:
        if not self.api_key:
            return None
        
        try:
            chat = self.get_chat(f"hackmate-{project_id}", mode)
            
            context_str = f"""
PROJECT CONTEXT:
- Problem: {context.problem_statement or 'Not defined yet'}
- Tech Stack: {', '.join(context.tech_stack) if context.tech_stack else 'Not decided'}
- Goals: {', '.join(context.goals) if context.goals else 'Not defined'}
- Constraints: {', '.join(context.constraints) if context.constraints else 'None specified'}
- Current Blockers: {', '.join(context.current_blockers) if context.current_blockers else 'None'}

RECENT DISCUSSION:
{transcript_text}

Based on this discussion in {mode.upper()} mode, provide ONE concise, high-impact suggestion. 
Format your response as JSON with keys: "content" (the suggestion), "type" (insight/action/warning/idea), "priority" (low/medium/high).
Only respond with the JSON object, nothing else."""

            message = UserMessage(text=context_str)
            response = await chat.send_message(message)
            
            # Parse JSON response
            try:
                # Clean up the response if it has markdown code blocks
                clean_response = response.strip()
                if clean_response.startswith("```"):
                    clean_response = clean_response.split("\n", 1)[1]
                if clean_response.endswith("```"):
                    clean_response = clean_response.rsplit("```", 1)[0]
                clean_response = clean_response.strip()
                
                suggestion_data = json.loads(clean_response)
                return {
                    "content": suggestion_data.get("content", response),
                    "type": suggestion_data.get("type", "insight"),
                    "priority": suggestion_data.get("priority", "medium")
                }
            except json.JSONDecodeError:
                return {
                    "content": response,
                    "type": "insight",
                    "priority": "medium"
                }
        except Exception as e:
            logger.error(f"AI analysis error: {e}")
            return None

ai_service = AIService()

# Helper functions
def serialize_datetime(dt):
    if isinstance(dt, datetime):
        return dt.isoformat()
    return dt

def serialize_doc(doc):
    """Serialize a MongoDB document for JSON response"""
    result = {}
    for key, value in doc.items():
        if key == '_id':
            continue
        if isinstance(value, datetime):
            result[key] = value.isoformat()
        elif isinstance(value, dict):
            result[key] = serialize_doc(value)
        elif isinstance(value, list):
            result[key] = [serialize_doc(v) if isinstance(v, dict) else v for v in value]
        else:
            result[key] = value
    return result

# API Routes

@api_router.get("/")
async def root():
    return {"message": "HackMate AI Backend"}

# Project endpoints
@api_router.post("/projects", response_model=Project)
async def create_project(input: ProjectCreate):
    project = Project(
        name=input.name,
        context=input.context if input.context else ProjectContext()
    )
    doc = project.model_dump()
    doc['created_at'] = serialize_datetime(doc['created_at'])
    doc['updated_at'] = serialize_datetime(doc['updated_at'])
    await db.projects.insert_one(doc)
    return project

@api_router.get("/projects", response_model=List[Project])
async def get_projects():
    projects = await db.projects.find({}, {"_id": 0}).to_list(100)
    for p in projects:
        if isinstance(p.get('created_at'), str):
            p['created_at'] = datetime.fromisoformat(p['created_at'])
        if isinstance(p.get('updated_at'), str):
            p['updated_at'] = datetime.fromisoformat(p['updated_at'])
    return projects

@api_router.get("/projects/{project_id}", response_model=Project)
async def get_project(project_id: str):
    project = await db.projects.find_one({"id": project_id}, {"_id": 0})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if isinstance(project.get('created_at'), str):
        project['created_at'] = datetime.fromisoformat(project['created_at'])
    if isinstance(project.get('updated_at'), str):
        project['updated_at'] = datetime.fromisoformat(project['updated_at'])
    return project

@api_router.patch("/projects/{project_id}", response_model=Project)
async def update_project(project_id: str, update: ProjectUpdate):
    update_data = {k: v for k, v in update.model_dump().items() if v is not None}
    if update_data.get('context'):
        update_data['context'] = update_data['context'].model_dump() if hasattr(update_data['context'], 'model_dump') else update_data['context']
    update_data['updated_at'] = datetime.now(timezone.utc).isoformat()
    
    result = await db.projects.update_one(
        {"id": project_id},
        {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Broadcast mode change
    if 'mode' in update_data:
        await manager.broadcast({
            "type": "mode_change",
            "mode": update_data['mode']
        }, project_id)
    
    return await get_project(project_id)

@api_router.delete("/projects/{project_id}")
async def delete_project(project_id: str):
    result = await db.projects.delete_one({"id": project_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    # Clean up related data
    await db.transcripts.delete_many({"project_id": project_id})
    await db.suggestions.delete_many({"project_id": project_id})
    await db.tasks.delete_many({"project_id": project_id})
    await db.milestones.delete_many({"project_id": project_id})
    return {"message": "Project deleted"}

# Transcript endpoints
@api_router.post("/transcripts", response_model=Transcript)
async def create_transcript(input: TranscriptCreate):
    transcript = Transcript(
        project_id=input.project_id,
        text=input.text,
        speaker=input.speaker
    )
    doc = transcript.model_dump()
    doc['timestamp'] = serialize_datetime(doc['timestamp'])
    await db.transcripts.insert_one(doc)
    
    # Broadcast new transcript
    await manager.broadcast({
        "type": "transcript",
        "data": serialize_doc(doc)
    }, input.project_id)
    
    return transcript

@api_router.get("/transcripts/{project_id}", response_model=List[Transcript])
async def get_transcripts(project_id: str, limit: int = 50):
    transcripts = await db.transcripts.find(
        {"project_id": project_id}, 
        {"_id": 0}
    ).sort("timestamp", -1).limit(limit).to_list(limit)
    for t in transcripts:
        if isinstance(t.get('timestamp'), str):
            t['timestamp'] = datetime.fromisoformat(t['timestamp'])
    transcripts.reverse()
    return transcripts

# Suggestion endpoints
@api_router.post("/suggestions", response_model=Suggestion)
async def create_suggestion(input: SuggestionCreate):
    suggestion = Suggestion(
        project_id=input.project_id,
        content=input.content,
        suggestion_type=input.suggestion_type,
        priority=input.priority
    )
    doc = suggestion.model_dump()
    doc['timestamp'] = serialize_datetime(doc['timestamp'])
    await db.suggestions.insert_one(doc)
    
    # Broadcast new suggestion
    await manager.broadcast({
        "type": "suggestion",
        "data": serialize_doc(doc)
    }, input.project_id)
    
    return suggestion

@api_router.get("/suggestions/{project_id}", response_model=List[Suggestion])
async def get_suggestions(project_id: str, status: Optional[str] = None, limit: int = 20):
    query = {"project_id": project_id}
    if status:
        query["status"] = status
    suggestions = await db.suggestions.find(query, {"_id": 0}).sort("timestamp", -1).limit(limit).to_list(limit)
    for s in suggestions:
        if isinstance(s.get('timestamp'), str):
            s['timestamp'] = datetime.fromisoformat(s['timestamp'])
    return suggestions

@api_router.patch("/suggestions/{suggestion_id}", response_model=Suggestion)
async def update_suggestion(suggestion_id: str, update: SuggestionUpdate):
    update_data = {k: v for k, v in update.model_dump().items() if v is not None}
    result = await db.suggestions.update_one(
        {"id": suggestion_id},
        {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Suggestion not found")
    suggestion = await db.suggestions.find_one({"id": suggestion_id}, {"_id": 0})
    if isinstance(suggestion.get('timestamp'), str):
        suggestion['timestamp'] = datetime.fromisoformat(suggestion['timestamp'])
    return suggestion

# Task endpoints
@api_router.post("/tasks", response_model=Task)
async def create_task(input: TaskCreate):
    task = Task(
        project_id=input.project_id,
        title=input.title,
        description=input.description,
        priority=input.priority
    )
    doc = task.model_dump()
    doc['created_at'] = serialize_datetime(doc['created_at'])
    await db.tasks.insert_one(doc)
    
    await manager.broadcast({
        "type": "task",
        "data": serialize_doc(doc)
    }, input.project_id)
    
    return task

@api_router.get("/tasks/{project_id}", response_model=List[Task])
async def get_tasks(project_id: str):
    tasks = await db.tasks.find({"project_id": project_id}, {"_id": 0}).to_list(100)
    for t in tasks:
        if isinstance(t.get('created_at'), str):
            t['created_at'] = datetime.fromisoformat(t['created_at'])
    return tasks

@api_router.patch("/tasks/{task_id}", response_model=Task)
async def update_task(task_id: str, update: TaskUpdate):
    update_data = {k: v for k, v in update.model_dump().items() if v is not None}
    result = await db.tasks.update_one(
        {"id": task_id},
        {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Task not found")
    task = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if isinstance(task.get('created_at'), str):
        task['created_at'] = datetime.fromisoformat(task['created_at'])
    return task

@api_router.delete("/tasks/{task_id}")
async def delete_task(task_id: str):
    result = await db.tasks.delete_one({"id": task_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Task not found")
    return {"message": "Task deleted"}

# Milestone endpoints
@api_router.post("/milestones", response_model=Milestone)
async def create_milestone(input: MilestoneCreate):
    milestone = Milestone(
        project_id=input.project_id,
        title=input.title,
        target_time=input.target_time
    )
    doc = milestone.model_dump()
    await db.milestones.insert_one(doc)
    
    await manager.broadcast({
        "type": "milestone",
        "data": serialize_doc(doc)
    }, input.project_id)
    
    return milestone

@api_router.get("/milestones/{project_id}", response_model=List[Milestone])
async def get_milestones(project_id: str):
    milestones = await db.milestones.find({"project_id": project_id}, {"_id": 0}).to_list(100)
    return milestones

@api_router.patch("/milestones/{milestone_id}", response_model=Milestone)
async def update_milestone(milestone_id: str, update: MilestoneUpdate):
    update_data = {k: v for k, v in update.model_dump().items() if v is not None}
    result = await db.milestones.update_one(
        {"id": milestone_id},
        {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Milestone not found")
    milestone = await db.milestones.find_one({"id": milestone_id}, {"_id": 0})
    return milestone

@api_router.delete("/milestones/{milestone_id}")
async def delete_milestone(milestone_id: str):
    result = await db.milestones.delete_one({"id": milestone_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Milestone not found")
    return {"message": "Milestone deleted"}

# Audio transcription endpoint
@api_router.post("/transcribe")
async def transcribe_audio(project_id: str, audio: UploadFile = File(...)):
    try:
        audio_data = await audio.read()
        file_ext = audio.filename.split(".")[-1] if audio.filename else "webm"
        
        text = await ai_service.transcribe_audio(audio_data, file_ext)
        
        if text and text.strip():
            # Create transcript
            transcript = Transcript(
                project_id=project_id,
                text=text,
                speaker="Team"
            )
            doc = transcript.model_dump()
            doc['timestamp'] = serialize_datetime(doc['timestamp'])
            await db.transcripts.insert_one(doc)
            
            # Broadcast
            await manager.broadcast({
                "type": "transcript",
                "data": serialize_doc(doc)
            }, project_id)
            
            return {"text": text, "transcript_id": transcript.id}
        
        return {"text": "", "transcript_id": None}
    except Exception as e:
        logger.error(f"Transcription error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# AI Analysis endpoint
@api_router.post("/analyze")
async def analyze_discussion(project_id: str):
    # Get project context
    project = await db.projects.find_one({"id": project_id}, {"_id": 0})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Get recent transcripts
    transcripts = await db.transcripts.find(
        {"project_id": project_id},
        {"_id": 0}
    ).sort("timestamp", -1).limit(10).to_list(10)
    
    if not transcripts:
        return {"message": "No transcripts to analyze"}
    
    transcript_text = "\n".join([f"[{t.get('speaker', 'Team')}]: {t['text']}" for t in reversed(transcripts)])
    
    context = ProjectContext(**project.get('context', {}))
    mode = project.get('mode', 'brainstorm')
    
    suggestion_data = await ai_service.analyze_and_suggest(project_id, transcript_text, context, mode)
    
    if suggestion_data:
        suggestion = Suggestion(
            project_id=project_id,
            content=suggestion_data['content'],
            suggestion_type=suggestion_data['type'],
            priority=suggestion_data['priority']
        )
        doc = suggestion.model_dump()
        doc['timestamp'] = serialize_datetime(doc['timestamp'])
        await db.suggestions.insert_one(doc)
        
        await manager.broadcast({
            "type": "suggestion",
            "data": serialize_doc(doc)
        }, project_id)
        
        return {"suggestion": serialize_doc(doc)}
    
    return {"message": "No suggestion generated"}

# WebSocket endpoint
@app.websocket("/ws/{project_id}")
async def websocket_endpoint(websocket: WebSocket, project_id: str):
    await manager.connect(websocket, project_id)
    try:
        while True:
            data = await websocket.receive_json()
            
            if data.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
            
            elif data.get("type") == "transcript":
                # Handle incoming transcript from audio
                text = data.get("text", "")
                speaker = data.get("speaker", "Team")
                
                if text.strip():
                    transcript = Transcript(
                        project_id=project_id,
                        text=text,
                        speaker=speaker
                    )
                    doc = transcript.model_dump()
                    doc['timestamp'] = serialize_datetime(doc['timestamp'])
                    await db.transcripts.insert_one(doc)
                    
                    await manager.broadcast({
                        "type": "transcript",
                        "data": serialize_doc(doc)
                    }, project_id)
            
            elif data.get("type") == "request_analysis":
                # Trigger AI analysis
                project = await db.projects.find_one({"id": project_id}, {"_id": 0})
                if project:
                    transcripts = await db.transcripts.find(
                        {"project_id": project_id},
                        {"_id": 0}
                    ).sort("timestamp", -1).limit(10).to_list(10)
                    
                    if transcripts:
                        transcript_text = "\n".join([f"[{t.get('speaker', 'Team')}]: {t['text']}" for t in reversed(transcripts)])
                        context = ProjectContext(**project.get('context', {}))
                        mode = project.get('mode', 'brainstorm')
                        
                        suggestion_data = await ai_service.analyze_and_suggest(project_id, transcript_text, context, mode)
                        
                        if suggestion_data:
                            suggestion = Suggestion(
                                project_id=project_id,
                                content=suggestion_data['content'],
                                suggestion_type=suggestion_data['type'],
                                priority=suggestion_data['priority']
                            )
                            doc = suggestion.model_dump()
                            doc['timestamp'] = serialize_datetime(doc['timestamp'])
                            await db.suggestions.insert_one(doc)
                            
                            await manager.broadcast({
                                "type": "suggestion",
                                "data": serialize_doc(doc)
                            }, project_id)
    
    except WebSocketDisconnect:
        manager.disconnect(websocket, project_id)
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        manager.disconnect(websocket, project_id)

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
