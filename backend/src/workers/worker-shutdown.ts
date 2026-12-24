interface CleanupStep {
  description: string;
  run: () => unknown | Promise<unknown>;
}

export const createWorkerShutdown = (
  workerName: string,
  steps: CleanupStep[]
): (() => Promise<void>) => {
  let shutdownPromise: Promise<void> | undefined;

  return () => {
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        console.log(`Shutting down ${workerName}...`);

        let failed = false;
        for (const step of steps) {
          try {
            await step.run();
          } catch (error) {
            failed = true;
            console.error(`Failed to close ${step.description}:`, error);
          }
        }

        if (failed) {
          process.exitCode = 1;
          console.error(`${workerName} shutdown completed with cleanup errors.`);
        } else {
          console.log(`${workerName} stopped.`);
        }
      })();
    }

    return shutdownPromise;
  };
};

export const registerWorkerShutdown = (
  shutdown: () => Promise<void>
): void => {
  const handleSignal = (signal: string): void => {
    void Promise.resolve().then(shutdown).catch((error) => {
      process.exitCode = 1;
      console.error(`Shutdown failed after ${signal}:`, error);
    });
  };

  process.on("SIGINT", () => handleSignal("SIGINT"));
  process.on("SIGTERM", () => handleSignal("SIGTERM"));
};
