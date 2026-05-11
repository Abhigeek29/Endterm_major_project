import express from "express"
import {
  askToAssistant,
  getCurrentUser,
  updateAssistant,
  uploadDocument,
  clearUserDocuments,
} from "../controllers/user.controllers.js"
import isAuth from "../middlewares/isAuth.js"
import upload from "../middlewares/multer.js"

const userRouter = express.Router()

userRouter.get("/current", isAuth, getCurrentUser)
userRouter.post("/update", isAuth, upload.single("assistantImage"), updateAssistant)
userRouter.post("/asktoassistant", isAuth, askToAssistant)

// RAG document routes
userRouter.post("/uploaddocument", isAuth, upload.single("document"), uploadDocument)
userRouter.delete("/cleardocuments", isAuth, clearUserDocuments)

export default userRouter
