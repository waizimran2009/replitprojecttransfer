import { Router, type IRouter } from "express";
import healthRouter from "./health";
import geminiRouter from "./gemini/index";
import imageRouter from "./image/index";
import qwenRouter from "./qwen/index";
import jarvisRouter from "./jarvis/index";

const router: IRouter = Router();

router.use(healthRouter);
router.use(geminiRouter);
router.use(imageRouter);
router.use(qwenRouter);
router.use(jarvisRouter);

export default router;
