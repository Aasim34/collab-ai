import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { ScrollArea } from "../components/ui/scroll-area";
import { Separator } from "../components/ui/separator";
import { Switch } from "../components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs";
import {
  Mic,
  MicOff,
  Brain,
  Lightbulb,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ChevronRight,
  Settings,
  Plus,
  Trash2,
  ArrowLeft,
  Zap,
  Code,
  Bug,
  Target,
  Clock,
  ListTodo,
  Sparkles,
  Send,
  RefreshCw
} from "lucide-react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const WS_URL = process.env.REACT_APP_BACKEND_URL.replace('https://', 'wss://').replace('http://', 'ws://');

export default function Dashboard() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  
  // Project state
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  
  // Mode state
  const [mode, setMode] = useState("brainstorm");
  
  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isAIListening, setIsAIListening] = useState(true);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  
  // Data state
  const [transcripts, setTranscripts] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  
  // Input state
  const [newTask, setNewTask] = useState("");
  const [newMilestone, setNewMilestone] = useState("");
  const [manualInput, setManualInput] = useState("");
  
  // WebSocket
  const wsRef = useRef(null);
  const transcriptEndRef = useRef(null);
  const suggestionsEndRef = useRef(null);
  
  // Context editing
  const [editingContext, setEditingContext] = useState(false);
  const [contextForm, setContextForm] = useState({
    problem_statement: "",
    tech_stack: "",
    goals: "",
    constraints: "",
    current_blockers: ""
  });

  // Fetch initial data
  useEffect(() => {
    fetchProject();
    fetchTranscripts();
    fetchSuggestions();
    fetchTasks();
    fetchMilestones();
    setupWebSocket();
    
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [projectId]);

  const fetchProject = async () => {
    try {
      const response = await axios.get(`${API}/projects/${projectId}`);
      setProject(response.data);
      setMode(response.data.mode || "brainstorm");
      setContextForm({
        problem_statement: response.data.context?.problem_statement || "",
        tech_stack: response.data.context?.tech_stack?.join(", ") || "",
        goals: response.data.context?.goals?.join(", ") || "",
        constraints: response.data.context?.constraints?.join(", ") || "",
        current_blockers: response.data.context?.current_blockers?.join(", ") || ""
      });
    } catch (error) {
      toast.error("Failed to load project");
      navigate("/");
    } finally {
      setLoading(false);
    }
  };

  const fetchTranscripts = async () => {
    try {
      const response = await axios.get(`${API}/transcripts/${projectId}`);
      setTranscripts(response.data);
    } catch (error) {
      console.error("Error fetching transcripts:", error);
    }
  };

  const fetchSuggestions = async () => {
    try {
      const response = await axios.get(`${API}/suggestions/${projectId}`);
      setSuggestions(response.data);
    } catch (error) {
      console.error("Error fetching suggestions:", error);
    }
  };

  const fetchTasks = async () => {
    try {
      const response = await axios.get(`${API}/tasks/${projectId}`);
      setTasks(response.data);
    } catch (error) {
      console.error("Error fetching tasks:", error);
    }
  };

  const fetchMilestones = async () => {
    try {
      const response = await axios.get(`${API}/milestones/${projectId}`);
      setMilestones(response.data);
    } catch (error) {
      console.error("Error fetching milestones:", error);
    }
  };

  const setupWebSocket = () => {
    const ws = new WebSocket(`${WS_URL}/ws/${projectId}`);
    
    ws.onopen = () => {
      console.log("WebSocket connected");
    };
    
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      if (data.type === "transcript") {
        setTranscripts(prev => [...prev, data.data]);
        scrollToBottom(transcriptEndRef);
      } else if (data.type === "suggestion") {
        setSuggestions(prev => [data.data, ...prev]);
        scrollToBottom(suggestionsEndRef);
        toast.info("New AI suggestion", {
          description: data.data.content.substring(0, 50) + "..."
        });
      } else if (data.type === "task") {
        setTasks(prev => [...prev, data.data]);
      } else if (data.type === "milestone") {
        setMilestones(prev => [...prev, data.data]);
      } else if (data.type === "mode_change") {
        setMode(data.mode);
      }
    };
    
    ws.onerror = (error) => {
      console.error("WebSocket error:", error);
    };
    
    ws.onclose = () => {
      console.log("WebSocket closed");
      // Reconnect after 3 seconds
      setTimeout(setupWebSocket, 3000);
    };
    
    wsRef.current = ws;
  };

  const scrollToBottom = (ref) => {
    setTimeout(() => {
      ref.current?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  // Recording functions
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        await sendAudioForTranscription(audioBlob);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start(1000); // Collect data every second
      setIsRecording(true);
      toast.success("Recording started");
    } catch (error) {
      console.error("Error starting recording:", error);
      toast.error("Could not access microphone");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      toast.info("Processing audio...");
    }
  };

  const sendAudioForTranscription = async (audioBlob) => {
    if (!isAIListening) return;
    
    const formData = new FormData();
    formData.append('audio', audioBlob, 'recording.webm');
    
    try {
      const response = await axios.post(
        `${API}/transcribe?project_id=${projectId}`,
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      
      if (response.data.text) {
        // Auto-analyze after transcription
        await triggerAnalysis();
      }
    } catch (error) {
      console.error("Transcription error:", error);
      toast.error("Failed to transcribe audio");
    }
  };

  const triggerAnalysis = async () => {
    try {
      await axios.post(`${API}/analyze?project_id=${projectId}`);
    } catch (error) {
      console.error("Analysis error:", error);
    }
  };

  // Manual transcript input
  const sendManualInput = async () => {
    if (!manualInput.trim()) return;
    
    try {
      await axios.post(`${API}/transcripts`, {
        project_id: projectId,
        text: manualInput.trim(),
        speaker: "Manual"
      });
      setManualInput("");
      
      // Trigger analysis if AI is listening
      if (isAIListening) {
        setTimeout(triggerAnalysis, 500);
      }
    } catch (error) {
      toast.error("Failed to add input");
    }
  };

  // Mode change
  const handleModeChange = async (newMode) => {
    try {
      await axios.patch(`${API}/projects/${projectId}`, { mode: newMode });
      setMode(newMode);
      toast.success(`Switched to ${newMode} mode`);
    } catch (error) {
      toast.error("Failed to change mode");
    }
  };

  // Context update
  const saveContext = async () => {
    try {
      const context = {
        problem_statement: contextForm.problem_statement,
        tech_stack: contextForm.tech_stack.split(",").map(s => s.trim()).filter(Boolean),
        goals: contextForm.goals.split(",").map(s => s.trim()).filter(Boolean),
        constraints: contextForm.constraints.split(",").map(s => s.trim()).filter(Boolean),
        current_blockers: contextForm.current_blockers.split(",").map(s => s.trim()).filter(Boolean)
      };
      
      await axios.patch(`${API}/projects/${projectId}`, { context });
      setProject(prev => ({ ...prev, context }));
      setEditingContext(false);
      toast.success("Context updated");
    } catch (error) {
      toast.error("Failed to save context");
    }
  };

  // Suggestion actions
  const handleSuggestionAction = async (suggestionId, status) => {
    try {
      await axios.patch(`${API}/suggestions/${suggestionId}`, { status });
      setSuggestions(prev => 
        prev.map(s => s.id === suggestionId ? { ...s, status } : s)
      );
      toast.success(status === "accepted" ? "Suggestion accepted!" : "Suggestion dismissed");
    } catch (error) {
      toast.error("Failed to update suggestion");
    }
  };

  // Task functions
  const addTask = async () => {
    if (!newTask.trim()) return;
    
    try {
      const response = await axios.post(`${API}/tasks`, {
        project_id: projectId,
        title: newTask.trim(),
        priority: "medium"
      });
      setTasks(prev => [...prev, response.data]);
      setNewTask("");
    } catch (error) {
      toast.error("Failed to add task");
    }
  };

  const updateTaskStatus = async (taskId, status) => {
    try {
      await axios.patch(`${API}/tasks/${taskId}`, { status });
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status } : t));
    } catch (error) {
      toast.error("Failed to update task");
    }
  };

  const deleteTask = async (taskId) => {
    try {
      await axios.delete(`${API}/tasks/${taskId}`);
      setTasks(prev => prev.filter(t => t.id !== taskId));
    } catch (error) {
      toast.error("Failed to delete task");
    }
  };

  // Milestone functions
  const addMilestone = async () => {
    if (!newMilestone.trim()) return;
    
    try {
      const response = await axios.post(`${API}/milestones`, {
        project_id: projectId,
        title: newMilestone.trim()
      });
      setMilestones(prev => [...prev, response.data]);
      setNewMilestone("");
    } catch (error) {
      toast.error("Failed to add milestone");
    }
  };

  const toggleMilestone = async (milestoneId, completed) => {
    try {
      await axios.patch(`${API}/milestones/${milestoneId}`, { completed });
      setMilestones(prev => prev.map(m => m.id === milestoneId ? { ...m, completed } : m));
    } catch (error) {
      toast.error("Failed to update milestone");
    }
  };

  // Get icon for suggestion type
  const getSuggestionIcon = (type) => {
    switch (type) {
      case "insight": return <Brain className="w-4 h-4" />;
      case "action": return <Zap className="w-4 h-4" />;
      case "warning": return <AlertTriangle className="w-4 h-4" />;
      case "idea": return <Lightbulb className="w-4 h-4" />;
      default: return <Sparkles className="w-4 h-4" />;
    }
  };

  // Mode icon
  const getModeIcon = (m) => {
    switch (m) {
      case "brainstorm": return <Lightbulb className="w-4 h-4" />;
      case "code": return <Code className="w-4 h-4" />;
      case "debug": return <Bug className="w-4 h-4" />;
      default: return <Lightbulb className="w-4 h-4" />;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-2 border-cyber-cyan border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-muted-foreground mt-4 font-mono">Loading project...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen h-screen bg-background grid-bg overflow-hidden">
      {/* Header */}
      <header className="h-16 border-b border-border/50 glass-panel flex items-center px-6 gap-4">
        <Button
          data-testid="back-btn"
          variant="ghost"
          size="sm"
          onClick={() => navigate("/")}
          className="hover:bg-white/10"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>
        
        <Separator orientation="vertical" className="h-8" />
        
        <h1 className="font-heading font-bold text-xl truncate flex-1">
          <span className="neon-text">{project?.name}</span>
        </h1>
        
        {/* Mode Switcher */}
        <Tabs value={mode} onValueChange={handleModeChange} className="hidden md:block">
          <TabsList className="bg-black/50 border border-white/10">
            <TabsTrigger 
              data-testid="mode-brainstorm"
              value="brainstorm" 
              className="data-[state=active]:bg-cyber-cyan data-[state=active]:text-black"
            >
              <Lightbulb className="w-4 h-4 mr-2" />
              Brainstorm
            </TabsTrigger>
            <TabsTrigger 
              data-testid="mode-code"
              value="code"
              className="data-[state=active]:bg-cyber-green data-[state=active]:text-black"
            >
              <Code className="w-4 h-4 mr-2" />
              Code
            </TabsTrigger>
            <TabsTrigger 
              data-testid="mode-debug"
              value="debug"
              className="data-[state=active]:bg-cyber-orange data-[state=active]:text-black"
            >
              <Bug className="w-4 h-4 mr-2" />
              Debug
            </TabsTrigger>
          </TabsList>
        </Tabs>
        
        {/* AI Listening Toggle */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground font-mono">AI</span>
          <Switch
            data-testid="ai-toggle"
            checked={isAIListening}
            onCheckedChange={setIsAIListening}
            className="data-[state=checked]:bg-cyber-cyan"
          />
        </div>
        
        {/* Record Button */}
        <Button
          data-testid="record-btn"
          onClick={isRecording ? stopRecording : startRecording}
          className={`${
            isRecording 
              ? "bg-destructive hover:bg-destructive/90 recording-pulse" 
              : "bg-cyber-cyan text-black hover:bg-cyber-cyan/90"
          } font-bold`}
        >
          {isRecording ? (
            <>
              <MicOff className="w-4 h-4 mr-2" />
              Stop
            </>
          ) : (
            <>
              <Mic className="w-4 h-4 mr-2" />
              Record
            </>
          )}
        </Button>
      </header>

      {/* Main Dashboard Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4 h-[calc(100vh-4rem)] overflow-hidden">
        
        {/* Left Panel - Project Context */}
        <div className="md:col-span-3 flex flex-col gap-4 overflow-hidden">
          <Card className="glass-panel flex-1 overflow-hidden flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="font-heading text-lg flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Target className="w-5 h-5 text-cyber-purple" />
                  Project Context
                </span>
                <Button
                  data-testid="edit-context-btn"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingContext(!editingContext)}
                  className="hover:bg-white/10"
                >
                  <Settings className="w-4 h-4" />
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-auto">
              {editingContext ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground font-mono">Problem</label>
                    <Textarea
                      data-testid="context-problem"
                      value={contextForm.problem_statement}
                      onChange={(e) => setContextForm(prev => ({ ...prev, problem_statement: e.target.value }))}
                      className="mt-1 bg-black/50 border-white/10 text-sm"
                      rows={2}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground font-mono">Tech Stack (comma-separated)</label>
                    <Input
                      data-testid="context-tech"
                      value={contextForm.tech_stack}
                      onChange={(e) => setContextForm(prev => ({ ...prev, tech_stack: e.target.value }))}
                      className="mt-1 bg-black/50 border-white/10 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground font-mono">Goals (comma-separated)</label>
                    <Input
                      data-testid="context-goals"
                      value={contextForm.goals}
                      onChange={(e) => setContextForm(prev => ({ ...prev, goals: e.target.value }))}
                      className="mt-1 bg-black/50 border-white/10 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground font-mono">Constraints (comma-separated)</label>
                    <Input
                      data-testid="context-constraints"
                      value={contextForm.constraints}
                      onChange={(e) => setContextForm(prev => ({ ...prev, constraints: e.target.value }))}
                      className="mt-1 bg-black/50 border-white/10 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground font-mono">Blockers (comma-separated)</label>
                    <Input
                      data-testid="context-blockers"
                      value={contextForm.current_blockers}
                      onChange={(e) => setContextForm(prev => ({ ...prev, current_blockers: e.target.value }))}
                      className="mt-1 bg-black/50 border-white/10 text-sm"
                    />
                  </div>
                  <Button
                    data-testid="save-context-btn"
                    onClick={saveContext}
                    className="w-full bg-cyber-purple hover:bg-cyber-purple/90"
                  >
                    Save Context
                  </Button>
                </div>
              ) : (
                <div className="space-y-4 text-sm">
                  <div>
                    <span className="text-xs text-muted-foreground font-mono block mb-1">Problem</span>
                    <p className="text-foreground">
                      {project?.context?.problem_statement || "Not defined yet"}
                    </p>
                  </div>
                  <Separator />
                  <div>
                    <span className="text-xs text-muted-foreground font-mono block mb-1">Tech Stack</span>
                    <div className="flex flex-wrap gap-1">
                      {project?.context?.tech_stack?.length > 0 ? (
                        project.context.tech_stack.map((tech, i) => (
                          <Badge key={i} variant="outline" className="text-xs border-cyber-cyan/30 text-cyber-cyan">
                            {tech}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-muted-foreground">Not decided</span>
                      )}
                    </div>
                  </div>
                  <Separator />
                  <div>
                    <span className="text-xs text-muted-foreground font-mono block mb-1">Goals</span>
                    <ul className="space-y-1">
                      {project?.context?.goals?.length > 0 ? (
                        project.context.goals.map((goal, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <ChevronRight className="w-3 h-3 mt-1 text-cyber-green" />
                            <span>{goal}</span>
                          </li>
                        ))
                      ) : (
                        <span className="text-muted-foreground">Not defined</span>
                      )}
                    </ul>
                  </div>
                  {project?.context?.current_blockers?.length > 0 && (
                    <>
                      <Separator />
                      <div>
                        <span className="text-xs text-muted-foreground font-mono block mb-1">Blockers</span>
                        <ul className="space-y-1">
                          {project.context.current_blockers.map((blocker, i) => (
                            <li key={i} className="flex items-start gap-2 text-cyber-orange">
                              <AlertTriangle className="w-3 h-3 mt-1" />
                              <span>{blocker}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Milestones */}
          <Card className="glass-panel max-h-48 overflow-hidden flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="font-heading text-lg flex items-center gap-2">
                <Clock className="w-5 h-5 text-cyber-orange" />
                Milestones
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-auto">
              <div className="space-y-2">
                {milestones.map((milestone) => (
                  <div
                    key={milestone.id}
                    data-testid={`milestone-${milestone.id}`}
                    className={`flex items-center gap-2 p-2 rounded-md transition-all ${
                      milestone.completed ? "bg-cyber-green/10" : "bg-white/5"
                    }`}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="p-0 h-auto hover:bg-transparent"
                      onClick={() => toggleMilestone(milestone.id, !milestone.completed)}
                    >
                      {milestone.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-cyber-green" />
                      ) : (
                        <div className="w-4 h-4 rounded-full border-2 border-white/30" />
                      )}
                    </Button>
                    <span className={`text-sm flex-1 ${milestone.completed ? "line-through text-muted-foreground" : ""}`}>
                      {milestone.title}
                    </span>
                  </div>
                ))}
                <div className="flex gap-2 mt-2">
                  <Input
                    data-testid="new-milestone-input"
                    placeholder="Add milestone..."
                    value={newMilestone}
                    onChange={(e) => setNewMilestone(e.target.value)}
                    onKeyPress={(e) => e.key === "Enter" && addMilestone()}
                    className="flex-1 h-8 text-sm bg-black/50 border-white/10"
                  />
                  <Button
                    data-testid="add-milestone-btn"
                    size="sm"
                    onClick={addMilestone}
                    className="bg-cyber-orange text-black hover:bg-cyber-orange/90"
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Center Panel - Transcription & AI Feed */}
        <div className="md:col-span-6 flex flex-col gap-4 overflow-hidden">
          {/* Transcription Stream */}
          <Card className="glass-panel flex-1 overflow-hidden flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="font-heading text-lg flex items-center gap-2">
                <Mic className="w-5 h-5 text-cyber-cyan" />
                Live Transcription
                {isRecording && (
                  <span className="flex items-center gap-1 text-xs text-destructive font-mono ml-auto">
                    <span className="w-2 h-2 rounded-full bg-destructive animate-pulse" />
                    Recording
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-hidden flex flex-col">
              <ScrollArea className="flex-1 pr-4">
                <div className="space-y-2 font-mono text-sm">
                  {transcripts.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">
                      Start recording to see transcriptions here...
                    </p>
                  ) : (
                    transcripts.map((transcript) => (
                      <motion.div
                        key={transcript.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="transcript-entry p-2 rounded bg-white/5 border-l-2 border-cyber-cyan/50"
                      >
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                          <span className="text-cyber-cyan">[{transcript.speaker}]</span>
                          <span>{new Date(transcript.timestamp).toLocaleTimeString()}</span>
                        </div>
                        <p className="text-foreground">{transcript.text}</p>
                      </motion.div>
                    ))
                  )}
                  <div ref={transcriptEndRef} />
                </div>
              </ScrollArea>
              
              {/* Manual Input */}
              <div className="flex gap-2 mt-3 pt-3 border-t border-border/50">
                <Input
                  data-testid="manual-input"
                  placeholder="Type input manually..."
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  onKeyPress={(e) => e.key === "Enter" && sendManualInput()}
                  className="flex-1 bg-black/50 border-white/10 font-mono text-sm"
                />
                <Button
                  data-testid="send-manual-btn"
                  onClick={sendManualInput}
                  className="bg-cyber-cyan text-black hover:bg-cyber-cyan/90"
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* AI Suggestions */}
          <Card className="glass-panel flex-1 overflow-hidden flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="font-heading text-lg flex items-center gap-2">
                <Brain className="w-5 h-5 text-cyber-purple" />
                AI Suggestions
                <Button
                  data-testid="refresh-suggestions-btn"
                  variant="ghost"
                  size="sm"
                  onClick={triggerAnalysis}
                  className="ml-auto hover:bg-white/10"
                >
                  <RefreshCw className="w-4 h-4" />
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-hidden">
              <ScrollArea className="h-full pr-4">
                <div className="space-y-3">
                  {suggestions.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">
                      AI suggestions will appear here as you discuss...
                    </p>
                  ) : (
                    <AnimatePresence>
                      {suggestions.filter(s => s.status !== "dismissed").map((suggestion) => (
                        <motion.div
                          key={suggestion.id}
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 20 }}
                          className={`p-3 rounded-lg bg-white/5 border-l-4 suggestion-${suggestion.suggestion_type} ${
                            suggestion.status === "accepted" ? "border-cyber-green" : ""
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <div className={`mt-0.5 ${
                              suggestion.suggestion_type === "warning" ? "text-cyber-orange" :
                              suggestion.suggestion_type === "action" ? "text-cyber-green" :
                              suggestion.suggestion_type === "idea" ? "text-cyber-purple" :
                              "text-cyber-cyan"
                            }`}>
                              {getSuggestionIcon(suggestion.suggestion_type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <Badge variant="outline" className={`text-[10px] priority-${suggestion.priority}`}>
                                  {suggestion.priority}
                                </Badge>
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {new Date(suggestion.timestamp).toLocaleTimeString()}
                                </span>
                              </div>
                              <p className="text-sm text-foreground whitespace-pre-wrap">
                                {suggestion.content}
                              </p>
                              {suggestion.status === "pending" && (
                                <div className="flex gap-2 mt-2">
                                  <Button
                                    data-testid={`accept-suggestion-${suggestion.id}`}
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 text-xs hover:bg-cyber-green/20 hover:text-cyber-green"
                                    onClick={() => handleSuggestionAction(suggestion.id, "accepted")}
                                  >
                                    <CheckCircle2 className="w-3 h-3 mr-1" />
                                    Accept
                                  </Button>
                                  <Button
                                    data-testid={`dismiss-suggestion-${suggestion.id}`}
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 text-xs hover:bg-destructive/20 hover:text-destructive"
                                    onClick={() => handleSuggestionAction(suggestion.id, "dismissed")}
                                  >
                                    <XCircle className="w-3 h-3 mr-1" />
                                    Dismiss
                                  </Button>
                                </div>
                              )}
                              {suggestion.status === "accepted" && (
                                <Badge className="mt-2 bg-cyber-green/20 text-cyber-green text-[10px]">
                                  <CheckCircle2 className="w-3 h-3 mr-1" />
                                  Accepted
                                </Badge>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  )}
                  <div ref={suggestionsEndRef} />
                </div>
              </ScrollArea>
            </CardContent>
          </Card>
        </div>

        {/* Right Panel - Tasks */}
        <div className="md:col-span-3 flex flex-col overflow-hidden">
          <Card className="glass-panel flex-1 overflow-hidden flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="font-heading text-lg flex items-center gap-2">
                <ListTodo className="w-5 h-5 text-cyber-green" />
                Tasks
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-hidden flex flex-col">
              <ScrollArea className="flex-1 pr-4">
                <div className="space-y-2">
                  {tasks.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8 text-sm">
                      No tasks yet. Add your first task below.
                    </p>
                  ) : (
                    tasks.map((task) => (
                      <motion.div
                        key={task.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        data-testid={`task-${task.id}`}
                        className={`p-3 rounded-lg bg-white/5 border border-border/30 ${
                          task.status === "completed" ? "opacity-60" : ""
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="p-0 h-auto hover:bg-transparent mt-0.5"
                            onClick={() => updateTaskStatus(
                              task.id, 
                              task.status === "completed" ? "pending" : "completed"
                            )}
                          >
                            {task.status === "completed" ? (
                              <CheckCircle2 className="w-4 h-4 text-cyber-green" />
                            ) : task.status === "in_progress" ? (
                              <div className="w-4 h-4 rounded-full border-2 border-cyber-cyan bg-cyber-cyan/20" />
                            ) : (
                              <div className="w-4 h-4 rounded-full border-2 border-white/30" />
                            )}
                          </Button>
                          <div className="flex-1 min-w-0">
                            <p className={`text-sm ${
                              task.status === "completed" ? "line-through text-muted-foreground" : ""
                            }`}>
                              {task.title}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <Badge 
                                variant="outline" 
                                className={`text-[10px] priority-${task.priority}`}
                              >
                                {task.priority}
                              </Badge>
                              <Badge 
                                variant="outline" 
                                className={`text-[10px] status-${task.status}`}
                              >
                                {task.status.replace("_", " ")}
                              </Badge>
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="p-1 h-auto hover:bg-destructive/20 hover:text-destructive"
                            onClick={() => deleteTask(task.id)}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </motion.div>
                    ))
                  )}
                </div>
              </ScrollArea>
              
              {/* Add Task Input */}
              <div className="flex gap-2 mt-3 pt-3 border-t border-border/50">
                <Input
                  data-testid="new-task-input"
                  placeholder="Add task..."
                  value={newTask}
                  onChange={(e) => setNewTask(e.target.value)}
                  onKeyPress={(e) => e.key === "Enter" && addTask()}
                  className="flex-1 bg-black/50 border-white/10 text-sm"
                />
                <Button
                  data-testid="add-task-btn"
                  onClick={addTask}
                  className="bg-cyber-green text-black hover:bg-cyber-green/90"
                >
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
