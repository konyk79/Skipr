import { Express } from "express";
import { parseAgentNextRequest, parseAgentReportRequest } from "../dtos/agentDto";
import { AgentService } from "../services/agentService";

export function registerAgentController(app: Express, agentService: AgentService) {
  app.post("/agent/next", async (req, res) => {
    const dto = parseAgentNextRequest(req.body);
    if (!dto) {
      res.status(400).json({ error: "Invalid body. Expected { agentId }." });
      return;
    }

    const out = await agentService.next(dto.agentId);
    res.status(200).json(out);
  });

  app.post("/agent/report", async (req, res) => {
    const dto = parseAgentReportRequest(req.body);
    if (!dto) {
      res.status(400).json({ error: "Invalid body. Expected { agentId, commandId, status, result }." });
      return;
    }

    const out = await agentService.report(dto);
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.status(200).json({ ok: true });
  });
}

