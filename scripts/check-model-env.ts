import { ModelConfigError } from "../packages/core/src/errors";
import { resolveModelConfig } from "../packages/rag/src/model-config";

try {
  const config = resolveModelConfig(process.env);

  console.log(
    `generation: ${config.generation.provider} / ${config.generation.model}`,
  );
  console.log(
    `embedding: ${config.embedding.provider} / ${config.embedding.model} (${config.embedding.dimensions})`,
  );
} catch (error) {
  if (error instanceof ModelConfigError) {
    console.error(error.message);
    process.exitCode = 1;
  } else {
    throw error;
  }
}
