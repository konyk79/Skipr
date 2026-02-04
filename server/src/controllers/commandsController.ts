import { Express } from "express";
import { parseCreateCommandDto } from "../dtos/createCommandDto";
import { CommandsService } from "../services/commandsService";

export function registerCommandsController(app: Express, commandsService: CommandsService) {
  app.post("/commands", async (req, res) => {
    const dto = parseCreateCommandDto(req.body);
    if (!dto) {
      res.status(400).json({ error: "Invalid body. Expected { type, payload }." });
      return;
    }

    const { commandId } = await commandsService.createCommand(dto);
    res.status(200).json({ commandId });
  });

  // List "active" commands for debug/testing: only PENDING and RUNNING.
  app.get("/commands/active", async (_req, res) => {
    const rows = await commandsService.listPendingAndRunning();
    res.status(200).json({ commands: rows });
  });

  app.get("/commands/:id", async (req, res) => {
    const status = await commandsService.getStatus(req.params.id);
    if (!status) {
      res.status(404).json({ error: "Command not found" });
      return;
    }
    res.status(200).json(status);
  });
}

