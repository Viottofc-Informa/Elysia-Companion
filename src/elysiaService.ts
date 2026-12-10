import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as util from 'util';
import { ModelsResponse, parseModelsJson } from './modelCatalog';

const execAsync = util.promisify(cp.exec);

// Section headers in `--config` output. Used to disambiguate labels the CLI
// repeats across sections — 'Status' appears under both Usage and Compression.
const CONFIG_SECTIONS = ['Elysia Config', 'Usage', 'Compression'];

export interface ElysiaConfig {
  version: string;
  model: string;
  isPrivate: boolean;
  workspace: string;
  configId: string;
  langSmithEnabled: boolean;
  /**
   * Quota status from the Usage block ("Active"). Optional: the CLI omits the
   * whole Usage block when it cannot reach the gateway, so callers must handle
   * absence rather than render the string "undefined".
   */
  status?: string;
  usedAmount: number;
  totalAmount: number;
  percentage: number;
  /** True when the CLI reports "Used: -" — the monthly usage counter has just reset */
  isResetState: boolean;
  // New fields from v0.3.10+ config output
  context?: string;           // Context window size (e.g., "1048576 tokens")
  autoCompact?: string;       // Auto-compaction threshold (e.g., "900000 tokens")
  inputPrice?: string;        // Input price per 1M tokens (e.g., "$3.30 USD")
  outputPrice?: string;       // Output price per 1M tokens (e.g., "$16.50 USD")
  resets?: string;           // Reset frequency (e.g., "Monthly")
  expires?: string;           // Quota expiry date (e.g., "2026-12-31")
  compressionLog?: string;    // Path to compression log file
}

// Compression stats interfaces
export interface CompressionSession {
  requests: number;
  tokensSaved: number;
  compressionSavingsUsd: number;
  cacheSavingsUsd: number;
  totalInputTokens: number;
  totalInputCostUsd: number;
  savingsPercent: number;
  startedAt: string;
  lastActivityAt: string;
}

export interface CompressionLifetime {
  requests: number;
  tokensSaved: number;
  compressionSavingsUsd: number;
  cacheSavingsUsd: number;
  totalInputTokens: number;
  totalInputCostUsd: number;
}

export interface ProjectStats {
  requests: number;
  tokensSaved: number;
  compressionSavingsUsd: number;
  totalInputTokens: number;
  totalInputCostUsd: number;
  lastActivityAt: string;
  savingsPercent: number;
}

export interface ModelStats {
  requests: number;
  tokensSaved: number;
  compressionSavingsUsd: number;
  totalInputTokens: number;
  totalInputCostUsd: number;
  savingsPercent: number;
}

export interface RecentRequest {
  requestId: string;
  timestamp: string;
  model: string;
  inputTokensOriginal: number;
  inputTokensOptimized: number;
  outputTokens: number;
  tokensSaved: number;
  savingsPercent: number;
  transformsApplied: string[];
}

export interface CompressionStats {
  enabled: boolean;
  port: number;
  mode: string;
  session: CompressionSession;
  lifetime: CompressionLifetime;
  projects: Record<string, ProjectStats>;
  byModel: Record<string, ModelStats>;
  recentRequests: RecentRequest[];
}

export class ElysiaService {
  private outputChannel: vscode.OutputChannel;

  constructor(outputChannel: vscode.OutputChannel) {
    this.outputChannel = outputChannel;
  }

  async fetchConfig(): Promise<ElysiaConfig | null> {
    const config = vscode.workspace.getConfiguration('elysiaUsage');
    const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');

    try {
      // Try the configured path first, then fallback to common locations
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      // Build the command - on Windows, use cmd.exe /c for .cmd files
      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const execCommand = isWindows && isCmdFile
        ? `cmd.exe /c "${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine(`Executing: ${execCommand} --config`);

      // Use spawn instead of exec to handle large outputs and Unicode issues better
      const stdout = await this.executeCommand(`${execCommand} --config`);

      if (!stdout) {
        this.outputChannel.appendLine('No output from elysia-code command');
        return null;
      }

      return this.parseConfigOutput(stdout);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`Failed to fetch Elysia config: ${errorMessage}`);
      return null;
    }
  }

  private executeCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const isWindows = process.platform === 'win32';
      const shell = isWindows ? 'cmd.exe' : '/bin/sh';
      const shellFlag = isWindows ? '/c' : '-c';

      // For Windows .cmd files, command already includes cmd.exe /c
      // For other cases, wrap in shell
      const actualCommand = command.includes('cmd.exe /c') ? command : `${command}`;
      const args = command.includes('cmd.exe /c')
        ? actualCommand.split(' ').slice(1)
        : [shellFlag, actualCommand];

      this.outputChannel.appendLine(`Spawning: ${shell} ${args.join(' ')}`);

      const proc = cp.spawn(shell, args, {
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      });

      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      proc.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      proc.on('close', (code) => {
        // elysia-code exits with error code 1 due to Unicode bug, but still outputs data
        if (stdout.length > 0) {
          this.outputChannel.appendLine(`Command output received (${stdout.length} chars), exit code: ${code}`);
          if (stderr) {
            this.outputChannel.appendLine(`Stderr (ignoring): ${stderr.substring(0, 200)}`);
          }
          resolve(stdout);
        } else if (stderr) {
          reject(new Error(stderr));
        } else {
          reject(new Error(`Command exited with code ${code}`));
        }
      });

      proc.on('error', (err) => {
        reject(err);
      });
    });
  }

  private async resolveElysiaCommand(configuredPath: string): Promise<string> {
    const os = process.platform;

    // Test if configured path works
    if (await this.commandExists(configuredPath)) {
      return configuredPath;
    }

    // Windows-specific paths
    if (os === 'win32') {
      const homeDir = process.env.USERPROFILE || process.env.HOME;
      const possiblePaths = [
        `${homeDir}\\.local\\bin\\elysia-code.cmd`,
        `${homeDir}\\.local\\bin\\elysia-code`,
        `${homeDir}\\AppData\\Local\\elysia-code\\elysia-code.exe`,
        'elysia-code.cmd',
        'elysia-code'
      ];

      for (const path of possiblePaths) {
        if (await this.commandExists(path)) {
          this.outputChannel.appendLine(`Found elysia-code at: ${path}`);
          return path;
        }
      }
    }

    // Unix/Linux/macOS paths
    const unixPaths = [
      `${process.env.HOME}/.local/bin/elysia-code`,
      '/usr/local/bin/elysia-code',
      '/usr/bin/elysia-code',
      'elysia-code'
    ];

    for (const path of unixPaths) {
      if (await this.commandExists(path)) {
        this.outputChannel.appendLine(`Found elysia-code at: ${path}`);
        return path;
      }
    }

    // Fallback to configured path if nothing found
    return configuredPath;
  }

  private async commandExists(command: string): Promise<boolean> {
    return new Promise((resolve) => {
      // Use 'where' on Windows, 'which' on Unix
      const checkCmd = process.platform === 'win32' ? 'where' : 'which';
      const testCmd = command.includes(' ') ? `"${command}"` : command;

      cp.exec(`${checkCmd} ${testCmd} 2>nul`, { timeout: 5000 }, (error) => {
        resolve(!error);
      });
    });
  }

  private parseConfigOutput(output: string): ElysiaConfig | null {
    try {
      const lines = output.split('\n');
      const config: Partial<ElysiaConfig> = {};

      // Which section the current line belongs to. The CLI repeats the label
      // 'Status' under Usage ("Active") and under Compression ("enabled"), so a
      // bare startsWith('Status') takes whichever comes last — the compression one.
      let section = '';

      for (const line of lines) {
        const trimmed = line.trim();

        const header = CONFIG_SECTIONS.find((h) => trimmed === h);
        if (header) {
          section = header;
          continue;
        }

        // Parse Version
        if (trimmed.startsWith('Version')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.version = match[1].trim();
        }

        // Parse Model
        else if (trimmed.startsWith('Model')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.model = match[1].trim();
        }

        // Parse Context (e.g., "Context      : 1048576 tokens")
        else if (trimmed.startsWith('Context')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.context = match[1].trim();
        }

        // Parse Auto Compact (e.g., "Auto compact : 900000 tokens")
        else if (trimmed.startsWith('Auto compact')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.autoCompact = match[1].trim();
        }

        // Parse Input / 1M (e.g., "Input / 1M   : $3.30 USD")
        else if (trimmed.startsWith('Input / 1M')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.inputPrice = match[1].trim();
        }

        // Parse Output / 1M (e.g., "Output / 1M  : $16.50 USD")
        else if (trimmed.startsWith('Output / 1M')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.outputPrice = match[1].trim();
        }

        // Parse Private
        else if (trimmed.startsWith('Private')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.isPrivate = match[1].trim().toLowerCase() === 'true';
        }

        // Parse Workspace
        else if (trimmed.startsWith('Workspace')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.workspace = match[1].trim();
        }

        // Parse Config ID
        else if (trimmed.startsWith('Config ID')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.configId = match[1].trim();
        }

        // Parse LangSmith
        else if (trimmed.startsWith('LangSmith')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.langSmithEnabled = match[1].trim().toLowerCase() === 'enabled';
        }

        // Parse Status — the quota status, which lives under Usage only. The
        // Compression block has its own Status ("enabled"), handled by
        // getCompressionStatus(); letting it through here overwrote the quota
        // status, so the Configuration card read "enabled" instead of "Active".
        else if (trimmed.startsWith('Status') && section === 'Usage') {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.status = match[1].trim();
        }

        // Parse Resets (e.g., "Resets     : Monthly")
        else if (trimmed.startsWith('Resets')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.resets = match[1].trim();
        }

        // Parse Expires (e.g., "Expires    : 2026-12-31")
        else if (trimmed.startsWith('Expires')) {
          const match = trimmed.match(/:\s*(.+)/);
          if (match) config.expires = match[1].trim();
        }

        // Parse Usage - normal format:  "Used       : $115.8067 / $200.00"
        //               reset format:   "Used       : -"
        else if (trimmed.startsWith('Used')) {
          const match = trimmed.match(/:\s*\$([\d.]+)\s*\/\s*\$([\d.]+)/);
          if (match) {
            config.usedAmount = parseFloat(match[1]);
            config.totalAmount = parseFloat(match[2]);
          } else if (trimmed.match(/:\s*-/)) {
            // Month just reset — CLI reports "-" for both used and total
            config.usedAmount = 0;
            config.totalAmount = 0;
            config.isResetState = true;
          }
        }

        // Parse Log (Compression log path, e.g., "Log     : C:\Users\...\compression.log")
        // Note: Must check after Status to avoid conflicts, and verify it looks like a path
        else if (trimmed.startsWith('Log')) {
          const match = trimmed.match(/:\s*(.+\.log.*)/);
          if (match) config.compressionLog = match[1].trim();
        }
      }

      // Calculate percentage (0% when reset state — totalAmount is 0)
      if (config.usedAmount !== undefined && config.totalAmount !== undefined && config.totalAmount > 0) {
        config.percentage = (config.usedAmount / config.totalAmount) * 100;
      } else {
        config.percentage = 0;
      }

      // Default isResetState to false when not set
      if (config.isResetState === undefined) {
        config.isResetState = false;
      }

      // Validate required fields (usedAmount/totalAmount are allowed to be 0 in reset state)
      if (!config.version || config.usedAmount === undefined || config.totalAmount === undefined) {
        this.outputChannel.appendLine('Failed to parse required fields from Elysia config');
        return null;
      }

      return config as ElysiaConfig;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`Error parsing config: ${errorMessage}`);
      return null;
    }
  }

  getStatusColor(percentage: number): string {
    // Lighthouse thresholds: <45% green, 45-85% yellow, >85% red
    if (percentage >= 85) {
      return '#f14c4c'; // Red - critical
    } else if (percentage >= 45) {
      return '#ffcc00'; // Yellow - warning
    }
    return '#4ec9b0'; // Green - healthy
  }

  getStatusText(percentage: number): string {
    // Lighthouse icon thresholds: <45% green, 45-85% yellow, >85% red
    if (percentage >= 85) {
      return '$(testing-failed-icon)'; // Red lighthouse (or use '🚨')
    } else if (percentage >= 45) {
      return '$(warning)'; // Yellow warning
    }
    return '$(check)'; // Green check
  }

  getLighthouseEmoji(percentage: number): string {
    // Alternative: use emoji lighthouses
    if (percentage >= 85) {
      return '🔴'; // Red circle/faro
    } else if (percentage >= 45) {
      return '🟡'; // Yellow circle/faro
    }
    return '🟢'; // Green circle/faro
  }

  async restartCompression(): Promise<{ success: boolean; message: string; details?: string }> {
    try {
      const config = vscode.workspace.getConfiguration('elysiaUsage');
      const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      // Build the command for Windows
      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const baseCommand = isWindows && isCmdFile
        ? `cmd.exe /c "${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine('[ElysiaService] Restarting compression proxy...');

      // Current CLI: --compression-restart performs disable+enable internally and
      // prints "Compression proxy restarted". Older CLIs lack it, so fall back to
      // --compression-enable (which (re)starts the proxy and prints
      // "Compression enabled — proxy on port N").
      let output: string;
      try {
        output = await this.executeCommand(`${baseCommand} --compression-restart`);
        this.outputChannel.appendLine(`[ElysiaService] --compression-restart output: ${output.substring(0, 500)}`);
      } catch (e) {
        this.outputChannel.appendLine('[ElysiaService] --compression-restart unavailable, falling back to --compression-enable');
        output = await this.executeCommand(`${baseCommand} --compression-enable`);
        this.outputChannel.appendLine(`[ElysiaService] --compression-enable output: ${output.substring(0, 500)}`);
      }

      const ok =
        output.includes('Compression proxy restarted') ||
        (output.includes('Compression enabled') && output.includes('port')) ||
        output.includes('Compression is not enabled');

      if (!ok) {
        return {
          success: false,
          message: 'Compression restart did not confirm success',
          details: output
        };
      }

      return {
        success: true,
        message: 'Compression restarted successfully',
        details: output
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`[ElysiaService] Error restarting compression: ${errorMessage}`);
      return {
        success: false,
        message: `Error: ${errorMessage}`,
        details: errorMessage
      };
    }
  }

  /**
   * Get the gateway's model list with per-model metadata.
   *
   * Uses `--models-json` (CLI 0.3.13+). The previous line-based parser assumed one
   * bare id per line; 0.3.13 prints five lines per model, which made that parser
   * return 72 "models" including literal "Context", "Input" and "Output" rows.
   * Reading the JSON removes the parsing entirely — the CLI's keys are the contract,
   * and a shape change now fails loudly in tests instead of silently producing
   * garbage rows in the dropdown.
   */
  async getModels(): Promise<ModelsResponse> {
    const empty: ModelsResponse = { version: '', models: [], active: null };
    try {
      const config = vscode.workspace.getConfiguration('elysiaUsage');
      const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const execCommand = isWindows && isCmdFile
        ? `cmd.exe /c "${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine(`[ElysiaService] Fetching available models (JSON)...`);
      const output = await this.executeCommand(`${execCommand} --models-json`);
      this.outputChannel.appendLine(`[ElysiaService] Models output: ${output.substring(0, 500)}`);

      const parsed = parseModelsJson(output);
      this.outputChannel.appendLine(
        `[ElysiaService] Found ${parsed.models.length} models, active: ${parsed.active ?? 'none'}`
      );
      return parsed;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`[ElysiaService] Error fetching models: ${errorMessage}`);
      return empty;
    }
  }

  // Change to a specific model
  async changeModel(modelName: string): Promise<boolean> {
    try {
      const config = vscode.workspace.getConfiguration('elysiaUsage');
      const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      // Build the command - use double quotes for Windows paths
      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const execPath = isWindows && isCmdFile
        ? `"${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine(`[ElysiaService] Changing model to: ${modelName}`);
      this.outputChannel.appendLine(`[ElysiaService] Using exec: ${execPath} --model ${modelName}`);

      // Use execAsync instead of spawn to avoid argument parsing issues
      const { stdout, stderr } = await execAsync(`${execPath} --model "${modelName}"`, {
        timeout: 30000,
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      });

      const output = stdout || stderr || '';
      this.outputChannel.appendLine(`[ElysiaService] Change model output (${output.length} chars): ${output.substring(0, 500)}`);

      // Normalize output: lowercase + collapse whitespace to avoid encoding/spacing issues
      const normalized = output.toLowerCase().replace(/\s+/g, ' ');

      // Check success patterns (normalized)
      const hasOk = normalized.includes('ok');
      const hasUpdated = normalized.includes('model updated')
        || normalized.includes('model changed')
        || normalized.includes('updated')
        || normalized.includes('changed');
      const hasModelName = output.toLowerCase().includes(modelName.toLowerCase());

      this.outputChannel.appendLine(`[ElysiaService] hasOk=${hasOk}, hasUpdated=${hasUpdated}, hasModelName=${hasModelName}`);

      // (hasOk AND hasUpdated) OR modelName appears in output
      const success = (hasOk && hasUpdated) || hasModelName;

      if (success) {
        this.outputChannel.appendLine(`[ElysiaService] Model changed successfully to ${modelName}`);
      } else {
        this.outputChannel.appendLine(`[ElysiaService] Model change FAILED. Full output: ${output}`);
      }

      return success;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`[ElysiaService] Error changing model: ${errorMessage}`);
      return false;
    }
  }

  // Get compression status
  async getCompressionStatus(): Promise<{ enabled: boolean; output: string }> {
    try {
      const config = vscode.workspace.getConfiguration('elysiaUsage');
      const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const execCommand = isWindows && isCmdFile
        ? `cmd.exe /c "${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine(`[ElysiaService] Fetching compression status...`);
      const output = await this.executeCommand(`${execCommand} --compression-stats`);
      this.outputChannel.appendLine(`[ElysiaService] Compression status: ${output.substring(0, 500)}`);

      // Parse output - look for "Status : enabled" or "Status : disabled"
      const normalized = output.toLowerCase();
      const enabled = normalized.includes('enabled') ||
                     (normalized.includes('status') &&
                      normalized.includes('enabled') ||
                      normalized.includes(' Status  : enabled'));

      this.outputChannel.appendLine(`[ElysiaService] Compression enabled: ${enabled}`);
      return { enabled, output };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`[ElysiaService] Error fetching compression status: ${errorMessage}`);
      return { enabled: false, output: '' };
    }
  }

  // Toggle private mode
  async togglePrivateMode(enable: boolean): Promise<boolean> {
    try {
      const config = vscode.workspace.getConfiguration('elysiaUsage');
      const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      // Build the command
      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const execPath = isWindows && isCmdFile
        ? `"${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine(`[ElysiaService] Toggling private mode to: ${enable}`);
      const { stdout, stderr } = await execAsync(`${execPath} --private ${enable}`, {
        timeout: 30000,
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      });

      const output = stdout || stderr || '';
      this.outputChannel.appendLine(`[ElysiaService] Private mode output (${output.length} chars): ${output.substring(0, 500)}`);

      // Check success - look for "OK" and either "enabled" or "disabled"
      const normalized = output.toLowerCase();
      const success = normalized.includes('ok') &&
        (normalized.includes('enabled') || normalized.includes('disabled'));

      if (success) {
        this.outputChannel.appendLine(`[ElysiaService] Private mode ${enable ? 'enabled' : 'disabled'} successfully`);
      } else {
        this.outputChannel.appendLine(`[ElysiaService] Failed to toggle private mode`);
      }

      return success;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`[ElysiaService] Error toggling private mode: ${errorMessage}`);
      return false;
    }
  }

  // Fetch compression stats from --compression-stats --json
  async fetchCompressionStats(): Promise<CompressionStats | null> {
    try {
      const config = vscode.workspace.getConfiguration('elysiaUsage');
      const elysiaCodePath = config.get<string>('elysiaCodePath', 'elysia-code');
      const commandPath = await this.resolveElysiaCommand(elysiaCodePath);

      // Build the command
      const isWindows = process.platform === 'win32';
      const isCmdFile = commandPath.toLowerCase().endsWith('.cmd');
      const execPath = isWindows && isCmdFile
        ? `"${commandPath}"`
        : commandPath;

      this.outputChannel.appendLine(`[ElysiaService] Fetching compression stats...`);
      const { stdout, stderr } = await execAsync(`${execPath} --compression-stats --json`, {
        timeout: 30000,
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      });

      const output = stdout || stderr || '';
      this.outputChannel.appendLine(`[ElysiaService] Compression stats received (${output.length} chars)`);

      // Parse JSON response
      const stats = JSON.parse(output);

      // Transform raw stats into our interface
      return this.parseCompressionStats(stats);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.outputChannel.appendLine(`[ElysiaService] Error fetching compression stats: ${errorMessage}`);
      return null;
    }
  }

  // Parse raw compression stats JSON into typed structure
  private parseCompressionStats(raw: any): CompressionStats {
    const displaySession = raw.stats?.display_session || {};
    const persistentSavings = raw.stats?.persistent_savings || {};
    const projects = raw.stats?.savings?.per_project || {};
    const byModel = persistentSavings.by_model || {};
    const recentRequests = raw.stats?.recent_requests?.slice(0, 5) || [];

    // Transform recent requests
    const parsedRequests: RecentRequest[] = recentRequests.map((req: any) => ({
      requestId: req.request_id,
      timestamp: req.timestamp,
      model: req.model,
      inputTokensOriginal: req.input_tokens_original,
      inputTokensOptimized: req.input_tokens_optimized,
      outputTokens: req.output_tokens,
      tokensSaved: req.tokens_saved,
      savingsPercent: req.savings_percent,
      transformsApplied: req.transforms_applied || []
    }));

    // Transform projects
    const parsedProjects: Record<string, ProjectStats> = {};
    for (const [name, data] of Object.entries(projects)) {
      const p = data as any;
      parsedProjects[name] = {
        requests: p.requests,
        tokensSaved: p.tokens_saved,
        compressionSavingsUsd: p.compression_savings_usd,
        totalInputTokens: p.total_input_tokens,
        totalInputCostUsd: p.total_input_cost_usd,
        lastActivityAt: p.last_activity_at,
        savingsPercent: p.savings_percent
      };
    }

    // Transform models
    const parsedModels: Record<string, ModelStats> = {};
    for (const [name, data] of Object.entries(byModel)) {
      const m = data as any;
      parsedModels[name] = {
        requests: m.requests,
        tokensSaved: m.tokens_saved,
        compressionSavingsUsd: m.compression_savings_usd,
        totalInputTokens: m.total_input_tokens,
        totalInputCostUsd: m.total_input_cost_usd,
        savingsPercent: m.savings_percent
      };
    }

    return {
      enabled: raw.enabled ?? false,
      port: raw.port ?? 8787,
      mode: raw.stats?.summary?.mode || 'unknown',
      session: {
        requests: displaySession.requests || 0,
        tokensSaved: displaySession.tokens_saved || 0,
        compressionSavingsUsd: displaySession.compression_savings_usd || 0,
        cacheSavingsUsd: displaySession.cache_savings_usd || 0,
        totalInputTokens: displaySession.total_input_tokens || 0,
        totalInputCostUsd: displaySession.total_input_cost_usd || 0,
        savingsPercent: displaySession.savings_percent || 0,
        startedAt: displaySession.started_at || '',
        lastActivityAt: displaySession.last_activity_at || ''
      },
      lifetime: {
        requests: persistentSavings.lifetime?.requests || 0,
        tokensSaved: persistentSavings.lifetime?.tokens_saved || 0,
        compressionSavingsUsd: persistentSavings.lifetime?.compression_savings_usd || 0,
        cacheSavingsUsd: persistentSavings.lifetime?.cache_savings_usd || 0,
        totalInputTokens: persistentSavings.lifetime?.total_input_tokens || 0,
        totalInputCostUsd: persistentSavings.lifetime?.total_input_cost_usd || 0
      },
      projects: parsedProjects,
      byModel: parsedModels,
      recentRequests: parsedRequests
    };
  }
}
