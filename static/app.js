document.addEventListener("DOMContentLoaded", () => {

    // ===================================
    // ELEMENTS
    // ===================================

    const roughPrompt = document.getElementById("roughPrompt");
    const completedPrompt = document.getElementById("completedPrompt");

    const completePromptBtn = document.getElementById("completePromptBtn");
    const sendToCompressor = document.getElementById("sendToCompressor");

    const completionStatus = document.getElementById("completionStatus");

    const promptInput = document.getElementById("promptInput");
    const compressionRange = document.getElementById("compressionRange");

    const compressBtn = document.getElementById("compressBtn");
    const buttonLabel = compressBtn.querySelector(".button-label");

    const emptyState = document.getElementById("emptyState");
    const resultContent = document.getElementById("resultContent");

    const compressedText = document.getElementById("compressedText");

    const originalTokens = document.getElementById("originalTokens");
    const compressedTokens = document.getElementById("compressedTokens");
    const compressionRatio = document.getElementById("compressionRatio");

    const resultBadge = document.getElementById("resultBadge");
    const statusMessage = document.getElementById("statusMessage");

    const copyButton = document.getElementById("copyButton");
    const copyStatus = document.getElementById("copyStatus");

    const clearButton = document.getElementById("clearButton");

    const rangeValue = document.getElementById("rangeValue");


    // ===================================
    // SAFE JSON HANDLER
    // ===================================

    async function getJSONResponse(response) {

        const contentType =
            response.headers.get("content-type") || "";

        const responseText = await response.text();

        if (!contentType.includes("application/json")) {

            console.error("Server response:", responseText);

            throw new Error(
                `Server returned HTML instead of JSON. HTTP ${response.status}.`
            );

        }

        const data = JSON.parse(responseText);

        return data;

    }


    // ===================================
    // GEMINI PROMPT COMPLETION
    // ===================================

    completePromptBtn.addEventListener("click", async () => {

        const prompt = roughPrompt.value.trim();

        if (!prompt) {

            completionStatus.textContent =
                "Please enter your project idea.";

            return;

        }

        completePromptBtn.disabled = true;

        completePromptBtn.textContent = "Generating...";

        completionStatus.textContent =
            "Connecting to Gemini...";


        try {

            const response = await fetch("/api/complete", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({

                    prompt: prompt

                })

            });


            const data = await getJSONResponse(response);


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Gemini completion failed."
                );

            }


            completedPrompt.value = data.completed_prompt;

            completionStatus.textContent =
                "Prompt completed successfully using Gemini.";

        }

        catch (error) {

            console.error("Gemini error:", error);

            completionStatus.textContent = error.message;

        }

        finally {

            completePromptBtn.disabled = false;

            completePromptBtn.textContent =
                "✨ Complete Prompt";

        }

    });


    // ===================================
    // SEND GEMINI OUTPUT TO V4
    // ===================================

    sendToCompressor.addEventListener("click", () => {

        const prompt = completedPrompt.value.trim();

        if (!prompt) {

            completionStatus.textContent =
                "Generate a completed prompt first.";

            return;

        }

        promptInput.value = prompt;

        promptInput.dispatchEvent(
            new Event("input", { bubbles: true })
        );

        statusMessage.textContent =
            "Gemini prompt transferred to V4.";

        promptInput.scrollIntoView({

            behavior: "smooth",

            block: "center"

        });

    });


    // ===================================
    // NORMALIZE V4 RESPONSE
    // ===================================

    function normalizeResult(result, depth = 0) {

        if (depth > 6) {

            return {
                compressed: null
            };

        }


        // Direct string

        if (typeof result === "string") {

            return {
                compressed: result
            };

        }


        // Array response

        if (Array.isArray(result)) {

            // Common Gradio output order:
            // compressed text, original tokens,
            // compressed tokens, compression ratio.

            if (
                typeof result[0] === "string" &&
                result[0].trim()
            ) {

                return {

                    compressed: result[0],

                    original: result[1],

                    compressedTokens: result[2],

                    ratio: result[3]

                };

            }


            for (const item of result) {

                const nested = normalizeResult(
                    item,
                    depth + 1
                );

                if (
                    typeof nested.compressed === "string" &&
                    nested.compressed.trim()
                ) {

                    return nested;

                }

            }

            return {
                compressed: null
            };

        }


        // Object response

        if (result && typeof result === "object") {

            // Detect error

            if (result.success === false) {

                throw new Error(
                    result.error || "V4 compression failed."
                );

            }


            const compressed =
                result.compressed_prompt ??
                result.compressed_text ??
                result.compressed ??
                result.output_text ??
                result.generated_text ??
                result.text;


            if (
                typeof compressed === "string" &&
                compressed.trim()
            ) {

                return {

                    compressed: compressed,

                    original:
                        result.original_tokens ??
                        result.original_token_count,

                    compressedTokens:
                        result.compressed_tokens ??
                        result.compressed_token_count,

                    ratio:
                        result.compression_ratio ??
                        result.ratio

                };

            }


            // Nested response

            if (result.data !== undefined) {

                return normalizeResult(
                    result.data,
                    depth + 1
                );

            }


            if (result.result !== undefined) {

                return normalizeResult(
                    result.result,
                    depth + 1
                );

            }

        }


        return {
            compressed: null
        };

    }


    // ===================================
    // LLMLINGUA V4 COMPRESSION
    // ===================================

    compressBtn.addEventListener("click", async () => {

        const prompt = promptInput.value.trim();

        const targetReduction =
            Number(compressionRange.value);


        if (!prompt) {

            statusMessage.textContent =
                "Please enter a prompt to compress.";

            return;

        }


        compressBtn.disabled = true;

        buttonLabel.textContent = "Compressing...";

        statusMessage.textContent =
            "Connecting to LLMLingua V4...";

        resultBadge.textContent = "PROCESSING";


        try {

            const response = await fetch("/api/compress", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({

                    prompt: prompt,

                    target_reduction: targetReduction

                })

            });


            const data = await getJSONResponse(response);


            // Check backend errors

            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Compression failed."
                );

            }


            console.log("Complete V4 response:", data);


            // Extract compressed output

            const result = normalizeResult(data.data);


            if (
                typeof result.compressed !== "string" ||
                !result.compressed.trim()
            ) {

                console.error(
                    "Unexpected V4 response:",
                    data
                );

                throw new Error(
                    "V4 returned an unexpected response format."
                );

            }


            // Display compressed prompt

            compressedText.textContent =
                result.compressed;


            // Display statistics

            originalTokens.textContent =
                result.original ?? "--";

            compressedTokens.textContent =
                result.compressedTokens ?? "--";

            compressionRatio.textContent =
                result.ratio ?? "--";


            // Update UI

            emptyState.hidden = true;

            resultContent.hidden = false;

            resultBadge.textContent = "COMPLETED";

            statusMessage.textContent =
                "Prompt compressed successfully using LLMLingua V4.";

        }

        catch (error) {

            console.error("Compression error:", error);

            statusMessage.textContent =
                error.message;

            resultBadge.textContent = "ERROR";

        }

        finally {

            compressBtn.disabled = false;

            buttonLabel.textContent =
                "⚡ Compress with V4";

        }

    });


    // ===================================
    // COMPRESSION RANGE
    // ===================================

    compressionRange.addEventListener("input", () => {

        rangeValue.textContent =
            compressionRange.value + "%";

    });


    // ===================================
    // COPY COMPRESSED PROMPT
    // ===================================

    copyButton.addEventListener("click", async () => {

        try {

            await navigator.clipboard.writeText(
                compressedText.textContent
            );

            copyStatus.textContent = "Copied!";

        }

        catch (error) {

            copyStatus.textContent =
                "Unable to copy.";

        }

    });


    // ===================================
    // CLEAR COMPRESSOR
    // ===================================

    clearButton.addEventListener("click", () => {

        promptInput.value = "";

        compressedText.textContent = "";

        originalTokens.textContent = "--";

        compressedTokens.textContent = "--";

        compressionRatio.textContent = "--";

        resultContent.hidden = true;

        emptyState.hidden = false;

        resultBadge.textContent = "WAITING";

        statusMessage.textContent = "";

        copyStatus.textContent = "";

    });

});
