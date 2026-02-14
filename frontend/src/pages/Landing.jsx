import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { motion } from "framer-motion";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { 
  Zap, 
  Mic, 
  Brain, 
  Rocket, 
  Plus,
  ArrowRight,
  Clock,
  FolderOpen
} from "lucide-react";
import { toast } from "sonner";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function Landing() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [newProjectName, setNewProjectName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchProjects();
  }, []);

  const fetchProjects = async () => {
    try {
      const response = await axios.get(`${API}/projects`);
      setProjects(response.data);
    } catch (error) {
      console.error("Error fetching projects:", error);
      toast.error("Failed to load projects");
    } finally {
      setLoading(false);
    }
  };

  const createProject = async () => {
    if (!newProjectName.trim()) {
      toast.error("Please enter a project name");
      return;
    }
    
    setIsCreating(true);
    try {
      const response = await axios.post(`${API}/projects`, {
        name: newProjectName.trim()
      });
      toast.success("Project created!");
      navigate(`/dashboard/${response.data.id}`);
    } catch (error) {
      console.error("Error creating project:", error);
      toast.error("Failed to create project");
    } finally {
      setIsCreating(false);
    }
  };

  const features = [
    {
      icon: Mic,
      title: "Real-Time Transcription",
      description: "Voice-to-text powered by OpenAI Whisper with minimal latency"
    },
    {
      icon: Brain,
      title: "AI Insights",
      description: "GPT-5.2 analyzes discussions and provides actionable suggestions"
    },
    {
      icon: Zap,
      title: "Instant Feedback",
      description: "Get architecture decisions, debugging hints, and optimizations"
    },
    {
      icon: Rocket,
      title: "Hackathon Mode",
      description: "Optimized for speed, clarity, and MVP delivery"
    }
  ];

  return (
    <div className="min-h-screen bg-background grid-bg relative overflow-hidden">
      {/* Hero glow */}
      <div className="absolute inset-0 hero-glow pointer-events-none" />
      
      <div className="relative z-10 max-w-7xl mx-auto px-6 py-12">
        {/* Header */}
        <motion.header
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-16"
        >
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full glass-panel mb-6">
            <div className="w-2 h-2 rounded-full bg-cyber-cyan animate-pulse" />
            <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              AI-Powered Collaboration
            </span>
          </div>
          
          <h1 className="font-heading text-5xl md:text-7xl font-black tracking-tight mb-4">
            <span className="neon-text">HackMate</span>
            <span className="text-foreground"> AI</span>
          </h1>
          
          <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Your intelligent hackathon teammate. Real-time voice transcription, 
            AI-powered insights, and proactive collaboration to help you ship faster.
          </p>
        </motion.header>

        {/* Create Project Section */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="max-w-xl mx-auto mb-16"
        >
          <Card className="glass-panel border-cyber-cyan/30">
            <CardHeader>
              <CardTitle className="font-heading text-xl flex items-center gap-2">
                <Plus className="w-5 h-5 text-cyber-cyan" />
                Start New Project
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex gap-3">
                <Input
                  data-testid="project-name-input"
                  placeholder="Enter project name..."
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyPress={(e) => e.key === "Enter" && createProject()}
                  className="flex-1 bg-black/50 border-white/10 focus:border-cyber-cyan font-mono"
                />
                <Button
                  data-testid="create-project-btn"
                  onClick={createProject}
                  disabled={isCreating}
                  className="bg-cyber-cyan text-black hover:bg-cyber-cyan/90 hover:shadow-[0_0_20px_rgba(0,240,255,0.3)] font-bold uppercase tracking-wide"
                >
                  {isCreating ? "Creating..." : "Create"}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Features Grid */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.4 }}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-16"
        >
          {features.map((feature, index) => (
            <motion.div
              key={feature.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.5 + index * 0.1 }}
            >
              <Card className="glass-panel h-full hover:border-cyber-cyan/50 transition-all duration-300 hover:-translate-y-1">
                <CardContent className="pt-6">
                  <feature.icon className="w-10 h-10 text-cyber-cyan mb-4" />
                  <h3 className="font-heading font-bold text-lg mb-2">{feature.title}</h3>
                  <p className="text-sm text-muted-foreground">{feature.description}</p>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </motion.div>

        {/* Existing Projects */}
        {projects.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.8 }}
          >
            <h2 className="font-heading text-2xl font-bold mb-6 flex items-center gap-2">
              <FolderOpen className="w-6 h-6 text-cyber-purple" />
              Recent Projects
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((project) => (
                <Card
                  key={project.id}
                  data-testid={`project-card-${project.id}`}
                  className="glass-panel cursor-pointer hover:border-cyber-purple/50 transition-all duration-300 hover:-translate-y-1"
                  onClick={() => navigate(`/dashboard/${project.id}`)}
                >
                  <CardContent className="pt-6">
                    <h3 className="font-heading font-bold text-lg mb-2 truncate">
                      {project.name}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
                      <Clock className="w-3 h-3" />
                      <span>
                        {new Date(project.created_at).toLocaleDateString()}
                      </span>
                      <span className={`ml-auto px-2 py-0.5 rounded-full mode-${project.mode}`} style={{background: 'var(--mode-color, #00F0FF)', color: '#000'}}>
                        {project.mode}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </motion.div>
        )}

        {/* Loading state */}
        {loading && (
          <div className="text-center py-12">
            <div className="w-8 h-8 border-2 border-cyber-cyan border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-muted-foreground mt-4 font-mono text-sm">Loading projects...</p>
          </div>
        )}
      </div>
    </div>
  );
}
