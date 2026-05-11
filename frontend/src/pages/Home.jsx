import React, { useContext, useEffect, useRef, useState, useCallback } from 'react'
import { userDataContext } from '../context/UserContext'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import aiImg from "../assets/ai.gif"
import { CgMenuRight } from "react-icons/cg";
import { RxCross1 } from "react-icons/rx";
import userImg from "../assets/user.gif"

// ─── Microphone device check ──────────────────────────────────────────────────
async function getAudioInputDevices() {
  try {
    // Need at least a temporary permission request to enumerate labels
    const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    tempStream.getTracks().forEach(t => t.stop());
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === 'audioinput');
  } catch {
    return [];
  }
}

function Home() {
  const { userData, serverUrl, setUserData, getGeminiResponse, uploadDocument, clearDocuments, hasDocument, documentName } = useContext(userDataContext)
  const navigate = useNavigate()
  const [listening, setListening] = useState(false)
  const [userText, setUserText] = useState("")
  const [aiText, setAiText] = useState("")
  const [chatInput, setChatInput] = useState("")
  const [chatHistory, setChatHistory] = useState([])
  const [mode, setMode] = useState("voice")
  console.log("MODE:", mode);
  const isSpeakingRef = useRef(false)
  const recognitionRef = useRef(null)
  const [ham, setHam] = useState(false)
  const isRecognizingRef = useRef(false)
  const synth = window.speechSynthesis

  // ── RAG state ─────────────────────────────────────────────────────────────
  const [ragEnabled, setRagEnabled] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadStatus, setUploadStatus] = useState("")
  const [localHasDoc, setLocalHasDoc] = useState(false)
  const [localDocName, setLocalDocName] = useState(null)
  const fileInputRef = useRef(null)

  // ── Voice / hardware check state ──────────────────────────────────────────
  const [micError, setMicError] = useState(null)      // null | string
  const [audioDevices, setAudioDevices] = useState([]) // AudioInputDevice[]
  const [selectedDeviceId, setSelectedDeviceId] = useState(null)
  const [showDevicePicker, setShowDevicePicker] = useState(false)
  const micCheckDoneRef = useRef(false)

  // ── Sync RAG doc info from context ────────────────────────────────────────
  useEffect(() => {
    if (hasDocument) { setLocalHasDoc(true); setLocalDocName(documentName); }
  }, [hasDocument, documentName])

  // ── Mic hardware check on mount ───────────────────────────────────────────
  useEffect(() => {
    if (micCheckDoneRef.current) return
    micCheckDoneRef.current = true;

    (async () => {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognition) {
        setMicError("Speech recognition is not supported in this browser. Please use Chrome or Edge.");
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicError("Microphone access is not available in this browser/environment.");
        return;
      }
      try {
        await navigator.mediaDevices.getUserMedia({ audio: true });
        const devices = await getAudioInputDevices();
        setAudioDevices(devices);
        if (devices.length === 0) {
          setMicError("No microphone detected. Please connect a microphone and refresh, or switch device below.");
          setShowDevicePicker(true);
        } else {
          setMicError(null);
          setSelectedDeviceId(devices[0].deviceId);
        }
      } catch (err) {
        if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
          setMicError("No microphone found. Connect a microphone or switch to a device that has one.");
        } else if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          setMicError("Microphone permission denied. Please allow microphone access in browser settings.");
        } else {
          setMicError(`Microphone error: ${err.message}`);
        }
        setShowDevicePicker(true);
        const devices = await getAudioInputDevices();
        setAudioDevices(devices);
      }
    })();
  }, [])

  const handleLogOut = async () => {
    try {
      await axios.get(`${serverUrl}/api/auth/logout`, { withCredentials: true })
      setUserData(null)
      navigate("/signin")
    } catch (error) {
      setUserData(null)
      console.log(error)
    }
  }

  const startRecognition = () => {
    if (!isSpeakingRef.current && !isRecognizingRef.current) {
      try {
        recognitionRef.current?.start();
        console.log("Recognition requested to start");
      } catch (error) {
        if (error.name !== "InvalidStateError") {
          console.error("Start error:", error);
        }
      }
    }
  }

  const speak = (text) => {
    const utterence = new SpeechSynthesisUtterance(text)
    utterence.lang = 'hi-IN';
    const voices = window.speechSynthesis.getVoices()
    const hindiVoice = voices.find(v => v.lang === 'hi-IN');
    if (hindiVoice) utterence.voice = hindiVoice;

    isSpeakingRef.current = true
    utterence.onend = () => {
      setAiText("");
      isSpeakingRef.current = false;
      setTimeout(() => { startRecognition(); }, 800);
    }
    synth.cancel();
    synth.speak(utterence);
  }

  const handleCommand = (data, originalInput = "") => {
    const { type, userInput, response } = data;
    console.log("EXECUTING TYPE:", type);
    // const combined = ((userInput || "") + " " + (originalInput || "")).toLowerCase();
    // RAG/general answers — just speak, don't navigate
    if (type === "rag-answer" || type === "general") return;

    const combined = ((userInput || "") + " " + (originalInput || "")).toLowerCase();

    if (type === 'google-search' || combined.includes("google")) {
      const query = encodeURIComponent(userInput || chatInput);
      window.location.href = `https://www.google.com/search?q=${query}`;
      return;
    }
    if (type === 'youtube-search' || type === 'youtube-play' || combined.includes("youtube")) {
      const query = encodeURIComponent(userInput || chatInput);
      window.location.href = `https://www.youtube.com/results?search_query=${query}`;
      return;
    }
    if (type === "facebook-open" || combined.includes("facebook")) {
      window.open(`https://www.facebook.com/`, '_blank');
      return;
    }
    if (type === "instagram-open" || combined.includes("instagram")) {
      window.open(`https://www.instagram.com/`, '_blank');
      return;
    }
    if (type === "linkedin-open" || combined.includes("linkedin")) {
      window.open(`https://www.linkedin.com/`, '_blank');
      return;
    }
    if (type === 'calculator-open' || combined.includes("calculator")) {
      window.open(`https://www.google.com/search?q=calculator`, '_blank');
      return;
    }
    if (type === "weather-show" || combined.includes("weather")) {
      window.open(`https://www.google.com/search?q=weather`, '_blank');
      return;
    }
  }

  // ── RAG document upload ────────────────────────────────────────────────────
  const handleDocUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    setUploadStatus("Uploading & indexing…");
    try {
      await uploadDocument(file);
      setLocalHasDoc(true);
      setLocalDocName(file.name);
      setRagEnabled(true);
      setUploadStatus(`✅ "${file.name}" ready`);
    } catch (err) {
      setUploadStatus("❌ Upload failed. Try again.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const handleClearDoc = async () => {
    await clearDocuments();
    setLocalHasDoc(false);
    setLocalDocName(null);
    setRagEnabled(false);
    setUploadStatus("");
  }

  // ── Send chat message (with RAG flag) ─────────────────────────────────────
  const sendMessage = async () => {
    if (!chatInput.trim()) return;
    const userMsg = { sender: "user", text: chatInput };
    setChatHistory((prev) => [...prev, userMsg]);
    try {
      console.log("Sending:", chatInput);
      const data = await getGeminiResponse(chatInput, ragEnabled && localHasDoc);
      console.log("AI RESPONSE:", data);
      const botMsg = { sender: "bot", text: data.response };
      setChatHistory((prev) => [...prev, botMsg]);
      handleCommand(data, chatInput);
      setChatInput("");
    } catch (error) {
      console.error("Chat error:", error);
    }
  }

  // ── Speech recognition setup ───────────────────────────────────────────────
  useEffect(() => {
    // Don't start recognition if there is a mic error
    if (micError) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognitionRef.current = recognition;

    let isMounted = true;

    const startTimeout = setTimeout(() => {
      if (isMounted && mode === "voice" && !isSpeakingRef.current && !isRecognizingRef.current) {
        try {
          recognition.start();
          console.log("Recognition requested to start");
        } catch (e) {
          if (e.name !== "InvalidStateError") console.error(e);
        }
      }
    }, 1000);

    recognition.onstart = () => {
      isRecognizingRef.current = true;
      setListening(true);
      setMicError(null); // clear any previous error — mic is working
    };

    recognition.onend = () => {
      isRecognizingRef.current = false;
      setListening(false);
      if (mode === "chat") return;
      if (isMounted && !isSpeakingRef.current) {
        setTimeout(() => {
          if (isMounted && mode === "voice") {
            try {
              recognition.start();
              console.log("Recognition restarted");
            } catch (e) {
              if (e.name !== "InvalidStateError") console.error(e);
            }
          }
        }, 1000);
      }
    };

    recognition.onerror = (event) => {
      console.warn("Recognition error:", event.error);
      isRecognizingRef.current = false;
      setListening(false);

      // Classify hardware vs internal errors
      if (event.error === "not-allowed") {
        setMicError("Microphone permission denied. Please allow access and refresh.");
        setShowDevicePicker(true);
        return;
      }
      if (event.error === "no-speech") {
        // Non-fatal — just restart
      } else if (event.error === "audio-capture" || event.error === "device-not-found") {
        setMicError("No microphone detected. Please connect a microphone or select a different device.");
        setShowDevicePicker(true);
        getAudioInputDevices().then(setAudioDevices);
        return;
      } else if (event.error === "network") {
        setMicError("Network error during speech recognition. Check your internet connection.");
      }

      if (event.error !== "aborted" && isMounted && !isSpeakingRef.current && mode === "voice") {
        setTimeout(() => {
          if (isMounted) {
            try {
              recognition.start();
              console.log("Recognition restarted after error");
            } catch (e) {
              if (e.name !== "InvalidStateError") console.error(e);
            }
          }
        }, 1000);
      }
    };

    recognition.onresult = async (e) => {
      const transcript = e.results[e.results.length - 1][0].transcript.trim();
      if (transcript.toLowerCase().includes(userData.assistantName.toLowerCase())) {
        setAiText("");
        setUserText(transcript);
        recognition.stop();
        isRecognizingRef.current = false;
        setListening(false);
        const data = await getGeminiResponse(transcript, ragEnabled && localHasDoc);
        handleCommand(data);
        setAiText(data.response);
        speak(data.response);
        setUserText("");
      }
    };

    const greeting = new SpeechSynthesisUtterance(`Hello ${userData.name}, what can I help you with?`);
    greeting.lang = 'hi-IN';
    window.speechSynthesis.speak(greeting);

    return () => {
      isMounted = false;
      clearTimeout(startTimeout);
      recognition.stop();
      setListening(false);
      isRecognizingRef.current = false;
    };
  }, [mode, micError]);

  return (
    <div className='w-full h-[100vh] bg-gradient-to-t from-[black] to-[#02023d] flex justify-center items-center flex-col gap-[15px] overflow-hidden'>

      {/* Voice / Chat toggle — unchanged */}
      <div className="w-full flex justify-center gap-4 mb-4">
        <button
          onClick={() => setMode("voice")}
          className={`px-4 py-2 rounded-full ${mode === "voice" ? "bg-blue-500 text-white" : "bg-gray-200"}`}
        >
          🎤 Voice
        </button>
        <button
          onClick={() => setMode("chat")}
          className={`px-4 py-2 rounded-full ${mode === "chat" ? "bg-blue-500 text-white" : "bg-gray-200"}`}
        >
          💬 Chat
        </button>
      </div>

      {/* ── MIC ERROR BANNER + DEVICE PICKER ────────────────────────────────── */}
      {micError && (
        <div className="w-full max-w-[500px] bg-red-900/80 border border-red-500 text-white text-[13px] rounded-lg px-4 py-3 flex flex-col gap-2">
          <span>⚠️ {micError}</span>

          {showDevicePicker && (
            <div className="flex flex-col gap-2">
              {audioDevices.length > 0 ? (
                <>
                  <span className="text-gray-300">Select a microphone device:</span>
                  <select
                    className="bg-black text-white rounded p-1 text-[12px]"
                    value={selectedDeviceId || ""}
                    onChange={(e) => {
                      setSelectedDeviceId(e.target.value);
                      setMicError(null); // allow recognition to retry
                    }}
                  >
                    {audioDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Device ${d.deviceId.slice(0, 8)}`}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <span className="text-gray-300">No audio input devices found. Please connect a microphone and <button className="underline" onClick={() => window.location.reload()}>refresh</button>.</span>
              )}

              <button
                className="text-[12px] bg-white text-black rounded px-3 py-1 self-start"
                onClick={() => {
                  micCheckDoneRef.current = false;
                  setMicError(null);
                  setShowDevicePicker(false);
                  getAudioInputDevices().then(devices => {
                    setAudioDevices(devices);
                    if (devices.length > 0) {
                      setSelectedDeviceId(devices[0].deviceId);
                    }
                  });
                }}
              >
                🔄 Retry mic check
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── RAG DOCUMENT PANEL ──────────────────────────────────────────────── */}
      <div className="w-full max-w-[500px] bg-[#ffffff10] rounded-lg px-4 py-2 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-white text-[13px] font-semibold">📄 Document Q&A</span>

          <div className="flex items-center gap-2">
            {localHasDoc && (
              <label className="flex items-center gap-1 text-[12px] text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ragEnabled}
                  onChange={(e) => setRagEnabled(e.target.checked)}
                  className="accent-blue-400"
                />
                Use doc
              </label>
            )}

            {!localHasDoc ? (
              <>
                <button
                  className="text-[12px] bg-white text-black rounded px-3 py-1"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? "Uploading…" : "Upload PDF / DOCX / TXT"}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.txt,.md"
                  className="hidden"
                  onChange={handleDocUpload}
                />
              </>
            ) : (
              <button
                className="text-[12px] bg-red-500 text-white rounded px-3 py-1"
                onClick={handleClearDoc}
              >
                Clear doc
              </button>
            )}
          </div>
        </div>

        {localHasDoc && (
          <span className="text-green-400 text-[12px]">✅ {localDocName} — {ragEnabled ? "Active" : "Inactive (toggle to use)"}</span>
        )}
        {uploadStatus && !localHasDoc && (
          <span className="text-yellow-300 text-[12px]">{uploadStatus}</span>
        )}
      </div>
      {/* ── END RAG PANEL ───────────────────────────────────────────────────── */}

      <CgMenuRight className='lg:hidden text-white absolute top-[20px] right-[20px] w-[25px] h-[25px]' onClick={() => setHam(true)} />
      <div className={`absolute lg:hidden top-0 w-full h-full bg-[#00000053] backdrop-blur-lg p-[20px] flex flex-col gap-[20px] items-start ${ham ? "translate-x-0" : "translate-x-full"} transition-transform`}>
        <RxCross1 className=' text-white absolute top-[20px] right-[20px] w-[25px] h-[25px]' onClick={() => setHam(false)} />
        <button className='min-w-[150px] h-[60px]  text-black font-semibold   bg-white rounded-full cursor-pointer text-[19px] ' onClick={handleLogOut}>Log Out</button>
        <button className='min-w-[150px] h-[60px]  text-black font-semibold  bg-white  rounded-full cursor-pointer text-[19px] px-[20px] py-[10px] ' onClick={() => navigate("/customize")}>Customize your Assistant</button>
        <div className='w-full h-[2px] bg-gray-400'></div>
        <h1 className='text-white font-semibold text-[19px]'>History</h1>
        <div className='w-full h-[400px] gap-[20px] overflow-y-auto flex flex-col truncate'>
          {userData.history?.map((his) => (
            <div className='text-gray-200 text-[18px] w-full h-[30px]  '>{his}</div>
          ))}
        </div>
      </div>

      <button className='min-w-[150px] h-[60px] mt-[30px] text-black font-semibold absolute hidden lg:block top-[20px] right-[20px]  bg-white rounded-full cursor-pointer text-[19px] ' onClick={handleLogOut}>Log Out</button>
      <button className='min-w-[150px] h-[60px] mt-[30px] text-black font-semibold  bg-white absolute top-[100px] right-[20px] rounded-full cursor-pointer text-[19px] px-[20px] py-[10px] hidden lg:block ' onClick={() => navigate("/customize")}>Customize your Assistant</button>

      <div className='w-[300px] h-[400px] flex justify-center items-center overflow-hidden rounded-4xl shadow-lg'>
        <img src={userData?.assistantImage} alt="" className='h-full object-cover' />
      </div>
      <h1 className='text-white text-[18px] font-semibold'>I'm {userData?.assistantName}</h1>
      {!aiText && <img src={userImg} alt="" className='w-[200px]' />}
      {aiText && <img src={aiImg} alt="" className='w-[200px]' />}
      <h1 className='text-white text-[18px] font-semibold text-wrap'>{userText ? userText : aiText ? aiText : null}</h1>

      {/* Chat UI — unchanged */}
      {mode === "chat" && (
        <div className="w-full max-w-[500px] mt-[20px] bg-[#ffffff10] p-[10px] rounded-lg">
          <div className="h-[150px] overflow-y-auto flex flex-col gap-[5px] mb-[10px]">
            {chatHistory.map((msg, index) => (
              <div key={index} className="text-white text-[14px]">
                <strong>{msg.sender === "user" ? "You" : "AI"}:</strong> {msg.text}
              </div>
            ))}
          </div>
          <div className="flex gap-[10px]">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Type message..."
              className="flex-1 p-[8px] rounded bg-black text-white outline-none"
              onKeyDown={(e) => { if (e.key === "Enter") sendMessage(); }}
            />
            <button onClick={sendMessage} className="bg-white text-black px-[10px] rounded">
              Send
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default Home
