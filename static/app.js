
document.addEventListener("DOMContentLoaded", () => {

    // -----------------------------------
    // ELEMENTS
    // -----------------------------------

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


    // -----------------------------------
    // SAFE JSON RESPONSE HANDLER
    // -----------------------------------

    async function getJSONResponse(response) {

        const contentType = response.headers.get("content-type") || "";

        const responseText = await response.text();

        if (!contentType.includes("application/json")) {

            console.error("Non-JSON response:", responseText);

            throw new Error(
                `Server returned HTML instead of JSON. HTTP ${response.status}. ` +
                `Response: ${responseText.slice(0, 250)}`
            );

        }

        let data;

        try {

            data = JSON.parse(responseText);

        } catch (error) {

            console.error("Invalid JSON:", responseText);

            throw new Error("Server returned invalid JSON.");

        }

        return data;

    }


    // -----------------------------------
    // GEMINI PROMPT COMPLETION
    // -----------------------------------

    completePromptBtn.addEventListener("click", async () => {

        const prompt = roughPrompt.value.trim();

        if (!prompt) {

            completionStatus.textContent =
                "Please enter your project idea.";

            return;

        }

        completePromptBtn.disabled = true;

        completePromptBtn.textContent = "Generating...";

        completionStatus.textContent = "Connecting to Gemini...";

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

            console.error("Gemini Error:", error);

            completionStatus.textContent = error.message;

        }

        finally {

            completePromptBtn.disabled = false;

            completePromptBtn.textContent = "✨ Complete Prompt";

        }

    });


    // -----------------------------------
    // SEND GEMINI OUTPUT TO V4
    // -----------------------------------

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


    // -----------------------------------
    // FIND VALUE IN OBJECT
    // -----------------------------------

    function findValue(obj, keys) {

        if (!obj || typeof obj !== "object") {

            return undefined;

        }

        for (const key of keys) {

            if (
                obj[key] !== undefined &&
                obj[key] !== null
            ) {

                return obj[key];

            }

        }

        return undefined;

    }


    // -----------------------------------
    // V4 RESPONSE NORMALIZATION
    // -----------------------------------

    function normalizeResult(result, depth = 0) {

        if (depth > 5) {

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

            // Find the compressed text in the first
            // available string or nested object.

            for (const item of result) {

                if (typeof item === "string" && item.trim()) {

                    return {
                        compressed: item
                    };

                }

                if (item && typeof item === "object") {

                    const nestedResult = normalizeResult(
                        item,
                        depth + 1
                    );

                    if (
                        typeof nestedResult.compressed === "string" &&
                        nestedResult.compressed.trim()
                    ) {

                        return nestedResult;

                    }

                }

            }

            return {
                compressed: null
            };

        }


        // Object response

        if (result && typeof result === "object") {

            // Directly check common compressed output fields.

            const compressed = findValue(result, [

                "compressed_prompt",

                "compressed_text",

                "compressed",

                "compressed_output",

                "output",

                "text",

                "generated_text"

            ]);


            const original = findValue(result, [

                "original_tokens",

                "original_token_count",

                "originalTokens"

            ]);


            const compressedTokens = findValue(result, [

                "compressed_tokens",

                "compressed_token_count",

                "compressedTokens"

            ]);


            const ratio = findValue(result, [

                "compression_ratio",

                "ratio",

                "compressionRatio"

            ]);


            if (typeof compressed === "string" && compressed.trim()) {

                return {

                    compressed: compressed,

                    original: original,

                    compressedTokens: compressedTokens,

                    ratio: ratio

                };

            }


            // Handle Gradio nested response structures.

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


            if (result.output !== undefined) {

                return normalizeResult(
                    result.output,
                    depth + 1
                );

            }


            // Gradio file or component response.

            if (result.path || result.url) {

                console.warn(
                    "Gradio returned a file/component response:",
                    result
                );

            }

        }


        return {
            compressed: null
        };

    }


    // -----------------------------------
    // V4 COMPRESSOR
    // -----------------------------------

    compressBtn.addEventListener("click", async () => {

        const prompt = promptInput.value.trim();

        const targetReduction = Number(compressionRange.value);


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


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Compression failed."
                );

            }


            console.log("Complete V4 response:", data);


            const result = normalizeResult(data.data);


            if (
                typeof result.compressed !== "string" ||
                !result.compressed.trim()
            ) {

                console.error(
                    "Could not identify compressed output:",
                    data
                );

                throw new Error(
                    "V4 returned an unexpected response format. Check the browser console."
                );

            }


            // --------------------------------
            // DISPLAY COMPRESSED PROMPT
            // --------------------------------

            compressedText.textContent = result.compressed;


            // --------------------------------
            // DISPLAY TOKEN STATISTICS
            // --------------------------------

            originalTokens.textContent =
                result.original ?? "--";

            compressedTokens.textContent =
                result.compressedTokens ?? "--";

            compressionRatio.textContent =
                result.ratio ?? "--";


            // --------------------------------
            // UPDATE RESULT UI
            // --------------------------------

            emptyState.hidden = true;

            resultContent.hidden = false;

            resultBadge.textContent = "COMPLETED";

            statusMessage.textContent =
                "Prompt compressed successfully using LLMLingua V4.";

        }

        catch (error) {

            console.error("Compression Error:", error);

            statusMessage.textContent = error.message;

            resultBadge.textContent = "ERROR";

        }

        finally {

            compressBtn.disabled = false;

            buttonLabel.textContent = "⚡ Compress with V4";

        }

    });


    // -----------------------------------
    // COMPRESSION RANGE
    // -----------------------------------

    compressionRange.addEventListener("input", () => {

        rangeValue.textContent =
            compressionRange.value + "%";

    });


    // -----------------------------------
    // COPY COMPRESSED PROMPT
    // -----------------------------------

    copyButton.addEventListener("click", async () => {

        try {

            await navigator.clipboard.writeText(
                compressedText.textContent
            );

            copyStatus.textContent = "Copied!";

        }

        catch (error) {

            console.error("Copy Error:", error);

            copyStatus.textContent =
                "Unable to copy.";

        }

    });


    // -----------------------------------
    // CLEAR COMPRESSOR
    // -----------------------------------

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
