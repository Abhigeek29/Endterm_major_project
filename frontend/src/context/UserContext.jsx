import axios from 'axios'
import React, { createContext, useEffect, useState } from 'react'
export const userDataContext = createContext()

function UserContext({ children }) {
  const serverUrl = "http://localhost:8000"
  const [userData, setUserData] = useState(null)
  const [frontendImage, setFrontendImage] = useState(null)
  const [backendImage, setBackendImage] = useState(null)
  const [selectedImage, setSelectedImage] = useState(null)

  // RAG document state
  const [hasDocument, setHasDocument] = useState(false)
  const [documentName, setDocumentName] = useState(null)

  const handleCurrentUser = async () => {
    try {
      const result = await axios.get(`${serverUrl}/api/user/current`, { withCredentials: true })
      setUserData(result.data)
    } catch (error) {
      console.log(error)
    }
  }

  const getGeminiResponse = async (command, ragMode = false) => {
    try {
      const result = await axios.post(
        `${serverUrl}/api/user/asktoassistant`,
        { command, ragMode },
        { withCredentials: true }
      )
      return result.data
    } catch (error) {
      console.log("API ERROR:", error)
      return {
        type: "general",
        userInput: command,
        response: "Sorry, something went wrong.",
      }
    }
  }

  // Upload a document for RAG
  const uploadDocument = async (file) => {
    try {
      const formData = new FormData()
      formData.append("document", file)
      const result = await axios.post(
        `${serverUrl}/api/user/uploaddocument`,
        formData,
        {
          withCredentials: true,
          headers: { "Content-Type": "multipart/form-data" }
        }
      )
      setHasDocument(true)
      setDocumentName(file.name)
      return result.data
    } catch (error) {
      console.log("Document upload error:", error)
      throw error
    }
  }

  // Clear uploaded documents
  const clearDocuments = async () => {
    try {
      await axios.delete(`${serverUrl}/api/user/cleardocuments`, { withCredentials: true })
      setHasDocument(false)
      setDocumentName(null)
    } catch (error) {
      console.log("Clear documents error:", error)
    }
  }

  useEffect(() => {
    handleCurrentUser()
  }, [])

  const value = {
    serverUrl, userData, setUserData,
    backendImage, setBackendImage,
    frontendImage, setFrontendImage,
    selectedImage, setSelectedImage,
    getGeminiResponse,
    uploadDocument, clearDocuments,
    hasDocument, documentName
  }

  return (
    <userDataContext.Provider value={value}>
      {children}
    </userDataContext.Provider>
  )
}

export default UserContext
