document.addEventListener("DOMContentLoaded", () => {
    "use strict";

    // Keep the existing Gemini and LLMLingua API routes unchanged.
    const STORAGE_KEY = "promptStudio.v3";
    const THEME_KEY = "promptStudio.theme";
    const HISTORY_LIMIT = 40;
    const ESTIMATED_V4_LIMIT = 512;

    const $ = (id) => document.getElementById(id);

    const el = {
        roughPrompt: $("roughPrompt"),
        completedPrompt: $("completedPrompt"),
        completePromptBtn: $("completePromptBtn"),
        sendToCompressor: $("sendToCompressor"),
        completionStatus: $("completionStatus"),
        promptInput: $("promptInput"),
        compressionRange: $("compressionRange"),
        compressBtn: $("compressBtn"),
        buttonLabel: document.querySelector("#compressBtn .button-label"),
        emptyState: $("emptyState"),
        resultContent: $("resultContent"),
        compressedText: $("compressedText"),
        originalTokens: $("originalTokens"),
        compressedTokens: $("compressedTokens"),
        compressionRatio: $("compressionRatio"),
        resultBadge: $("resultBadge"),
        statusMessage: $("statusMessage"),
        copyButton: $("copyButton"),
        copyStatus: $("copyStatus"),
        clearButton: $("clearButton"),
        rangeValue: $("rangeValue"),
        templateSelect: $("templateSelect"),
        applyTemplateBtn: $("applyTemplateBtn"),
        roughTokenCount: $("roughTokenCount"),
        completedTokenCount: $("completedTokenCount"),
        completedWordCount: $("completedWordCount"),
        inputTokenCount: $("inputTokenCount"),
        inputWordCount: $("inputWordCount"),
        tokenWarning: $("tokenWarning"),
        qualityScore: $("qualityScore"),
        qualityBar: $("qualityBar"),
        qualityFeedback: $("qualityFeedback"),
        savePromptBtn: $("savePromptBtn"),
        downloadCompletedTxt: $("downloadCompletedTxt"),
        downloadCompletedMd: $("downloadCompletedMd"),
        downloadCompressedTxt: $("downloadCompressedTxt"),
        downloadReportBtn: $("downloadReportBtn"),
        originalCompare: $("originalCompare"),
        compressedCompare: $("compressedCompare"),
        comparisonSavings: $("comparisonSavings"),
        historyList: $("historyList"),
        historyEmpty: $("historyEmpty"),
        clearHistoryBtn: $("clearHistoryBtn"),
        analyticsRuns: $("analyticsRuns"),
        analyticsTokensSaved: $("analyticsTokensSaved"),
        analyticsAvgReduction: $("analyticsAvgReduction"),
        analyticsSavedPrompts: $("analyticsSavedPrompts"),
        themeToggle: $("themeToggle"),
        toast: $("toast")
    };

    const templates = {
        robotics: "Build a robotics project using ROS 2. Describe the robot hardware, sensors, actuators, coordinate frames, control architecture, software nodes, topics, safety requirements, simulation/testing approach, and expected behavior. Specify practical implementation steps and measurable outcomes.",

        computerVision: "Build a computer vision application using Python and OpenCV. Specify the input source, detection or recognition task, model/algorithm, preprocessing, real-time performance requirements, output visualization, evaluation metrics, error handling, and implementation steps.",

        machineLearning: "Build a machine learning project using Python and scikit-learn. Define the prediction task, dataset requirements, preprocessing, feature engineering, train/validation/test split, candidate algorithms, evaluation metrics, baseline, deployment approach, and reproducible implementation steps.",

        deepLearning: "Build a deep learning project using Python and PyTorch or TensorFlow. Define the task, dataset, model architecture, loss function, optimizer, training configuration, validation strategy, evaluation metrics, hardware constraints, checkpointing, and inference workflow.",

        webDevelopment: "Build a full-stack web application. Specify target users, core workflows, frontend, backend, API contracts, database schema, authentication and authorization needs, validation, error handling, security requirements, deployment, and acceptance criteria.",

        python: "Build a Python application. Define its purpose, user inputs and outputs, modules, data structures, libraries, validation rules, exception handling, configuration, tests, documentation, and step-by-step implementation plan.",

        dataAnalytics: "Create a data analytics project using Python, Pandas and visualization tools. Define the business or research questions, data sources, cleaning steps, exploratory analysis, metrics, visualizations, limitations, reproducible workflow, and expected insights."
    };

    let history = loadHistory();
    let lastCompression = null;
    let toastTimer = null;


    // ===================================
    // GENERAL HELPERS
    // ===================================

    function showToast(message) {

        if (!el.toast) return;

        el.toast.textContent = message;

        el.toast.classList.add("visible");

        clearTimeout(toastTimer);

        toastTimer = setTimeout(
            () => el.toast.classList.remove("visible"),
            2600
        );
    }


    function words(text) {

        const trimmed = (text || "").trim();

        return trimmed ? trimmed.split(/\s+/).length : 0;
    }


    // Approximate token estimate.
    // The exact V4 tokenizer is not available in the browser.

    function estimatedTokens(text) {

        const value = (text || "").trim();

        if (!value) return 0;

        return Math.ceil(value.length / 4);
    }


    function formatNumber(value) {

        return new Intl.NumberFormat().format(
            Math.max(0, Math.round(Number(value) || 0))
        );
    }


    function makeId() {

        return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }


    // ===================================
    // LOCAL STORAGE
    // ===================================

    function loadHistory() {

        try {

            const parsed = JSON.parse(
                localStorage.getItem(STORAGE_KEY) || "[]"
            );

            return Array.isArray(parsed) ? parsed : [];

        } catch (error) {

            console.warn("Could not read local prompt history:", error);

            return [];
        }
    }


    function persistHistory() {

        try {

            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(history.slice(0, HISTORY_LIMIT))
            );

        } catch (error) {

            console.warn("Could not save local prompt history:", error);

            showToast(
                "Browser storage is full. Export prompts you want to keep."
            );
        }

        renderHistory();

        renderAnalytics();
    }


    function addHistory(item) {

        history.unshift({

            id: makeId(),

            createdAt: new Date().toISOString(),

            ...item

        });

        history = history.slice(0, HISTORY_LIMIT);

        persistHistory();
    }


    // ===================================
    // DOWNLOAD HELPERS
    // ===================================

    function downloadFile(
        filename,
        content,
        mimeType = "text/plain;charset=utf-8"
    ) {

        const blob = new Blob(
            [content],
            { type: mimeType }
        );

        const url = URL.createObjectURL(blob);

        const anchor = document.createElement("a");

        anchor.href = url;

        anchor.download = filename;

        document.body.appendChild(anchor);

        anchor.click();

        anchor.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }


    function safeFilename(text) {

        return (text || "prompt")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 45) || "prompt";
    }


    // ===================================
    // JSON RESPONSE HANDLER
    // ===================================

    async function getJSONResponse(response) {

        const contentType =
            response.headers.get("content-type") || "";

        const responseText = await response.text();

        if (!contentType.includes("application/json")) {

            console.error(
                "Non-JSON server response:",
                responseText
            );

            throw new Error(
                `Server returned a non-JSON response (HTTP ${response.status}). Check Render logs.`
            );
        }

        try {

            return JSON.parse(responseText);

        } catch (error) {

            console.error(
                "Invalid JSON response:",
                responseText
            );

            throw new Error(
                "Server returned invalid JSON. Check Render logs."
            );
        }
    }


    // ===================================
    // LIVE TOKEN ESTIMATES
    // ===================================

    function updatePromptMeters() {

        const rough = el.roughPrompt.value;

        const completed = el.completedPrompt.value;

        const input = el.promptInput.value;

        const inputEstimate = estimatedTokens(input);


        el.roughTokenCount.textContent =
            `Approx. ${formatNumber(estimatedTokens(rough))} tokens`;

        el.completedTokenCount.textContent =
            `Approx. ${formatNumber(estimatedTokens(completed))} tokens`;

        el.completedWordCount.textContent =
            `${formatNumber(words(completed))} words`;

        el.inputTokenCount.textContent =
            `Approx. ${formatNumber(inputEstimate)} / ${ESTIMATED_V4_LIMIT} tokens`;

        el.inputWordCount.textContent =
            `${formatNumber(words(input))} words`;


        el.tokenWarning.hidden =
            !input || inputEstimate < 460;


        if (input && inputEstimate >= ESTIMATED_V4_LIMIT) {

            el.tokenWarning.textContent =
                `This prompt may exceed V4's 512-token limit (rough estimate: ${inputEstimate}). Shorten it before compression. The estimate is approximate; the model performs the exact check.`;

            el.tokenWarning.classList.add("warning-high");

        } else if (input && inputEstimate >= 460) {

            el.tokenWarning.textContent =
                `This prompt is approaching V4's 512-token limit (rough estimate: ${inputEstimate}). Consider shortening it.`;

            el.tokenWarning.classList.remove("warning-high");

        } else {

            el.tokenWarning.textContent = "";

            el.tokenWarning.classList.remove("warning-high");
        }
    }


    // ===================================
    // PROMPT QUALITY ANALYZER
    // ===================================

    function scorePrompt(text) {

        const value = (text || "").trim();

        if (!value) {

            return {
                score: 0,
                feedback: "Enter or generate a prompt to see a local quality estimate."
            };
        }


        let score = 0;

        const wordCount = words(value);


        const hasAction =
            /\b(build|create|develop|design|implement|analyze|classify|detect|train|deploy|write|generate|compare|optimize)\b/i.test(value);

        const hasTech =
            /\b(python|javascript|java|c\+\+|ros ?2|opencv|yolo|pytorch|tensorflow|scikit-learn|react|flask|api|sql|linux|gazebo|arduino|esp32)\b/i.test(value);

        const hasOutput =
            /\b(output|deliverable|result|dashboard|report|webcam|interface|application|system|model|prototype)\b/i.test(value);

        const hasConstraints =
            /\b(limit|constraint|accuracy|latency|memory|performance|edge case|validation|security|budget|real-time|real time|must|should)\b/i.test(value);

        const hasSteps =
            /\b(step|phase|workflow|implementation|pipeline|architecture|requirements)\b/i.test(value);

        const hasSpecificity =
            /\d|\b(using|with|for|from|to)\b/i.test(value);


        score += hasAction ? 15 : 0;
        score += hasTech ? 20 : 0;
        score += hasOutput ? 15 : 0;
        score += hasConstraints ? 15 : 0;
        score += hasSteps ? 15 : 0;
        score += hasSpecificity ? 10 : 0;

        score += wordCount >= 35
            ? 10
            : wordCount >= 15
                ? 7
                : wordCount >= 7
                    ? 4
                    : 0;

        score = Math.min(100, score);


        const missing = [];

        if (!hasAction) missing.push("a clear action");

        if (!hasTech) missing.push("tools or technologies");

        if (!hasOutput) missing.push("an expected output");

        if (!hasConstraints) missing.push("constraints or success criteria");

        if (!hasSteps) missing.push("implementation detail");


        let feedback = missing.length
            ? `Consider adding ${missing.slice(0, 3).join(", ")}.`
            : "Good coverage of action, technology, output and implementation detail.";


        if (wordCount < 8) {

            feedback =
                "Add more context: goal, tools, expected result and constraints.";
        }

        if (wordCount > 400) {

            feedback =
                "This prompt is very long. Remove repetition and prioritize essential requirements.";
        }

        return {
            score,
            feedback
        };
    }


    function updateQuality() {

        const text =
            el.completedPrompt.value.trim() ||
            el.roughPrompt.value.trim();

        const result = scorePrompt(text);

        el.qualityScore.textContent =
            text ? `${result.score} / 100` : "— / 100";

        el.qualityBar.style.width =
            `${result.score}%`;

        el.qualityFeedback.textContent =
            result.feedback;

        el.qualityBar.classList.toggle(
            "quality-low",
            result.score < 45
        );

        el.qualityBar.classList.toggle(
            "quality-mid",
            result.score >= 45 && result.score < 75
        );
    }


    // ===================================
    // PROMPT TEMPLATES
    // ===================================

    el.applyTemplateBtn.addEventListener("click", () => {

        const key = el.templateSelect.value;

        if (!key || !templates[key]) {

            showToast("Choose a template first.");

            return;
        }

        el.roughPrompt.value = templates[key];

        updatePromptMeters();

        updateQuality();

        el.roughPrompt.focus();

        showToast("Template added to your project idea.");
    });


    // ===================================
    // GEMINI PROMPT COMPLETION
    // ===================================

    el.completePromptBtn.addEventListener("click", async () => {

        const prompt = el.roughPrompt.value.trim();

        if (!prompt) {

            el.completionStatus.textContent =
                "Please enter your project idea.";

            return;
        }


        el.completePromptBtn.disabled = true;

        el.completePromptBtn.textContent = "Generating...";

        el.completionStatus.textContent =
            "Connecting to Gemini...";


        try {

            const response = await fetch("/api/complete", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    prompt
                })

            });


            const data = await getJSONResponse(response);


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Gemini completion failed."
                );
            }


            el.completedPrompt.value =
                data.completed_prompt || "";


            updatePromptMeters();

            updateQuality();


            el.completionStatus.textContent =
                "Prompt completed successfully using Gemini.";


            addHistory({

                type: "Gemini completion",

                title: prompt.slice(0, 72),

                input: prompt,

                output: el.completedPrompt.value

            });

        } catch (error) {

            console.error("Gemini error:", error);

            el.completionStatus.textContent =
                error.message;

        } finally {

            el.completePromptBtn.disabled = false;

            el.completePromptBtn.textContent =
                "✨ Complete Prompt";
        }

    });


    el.roughPrompt.addEventListener("input", () => {

        updatePromptMeters();

        if (!el.completedPrompt.value.trim()) {
            updateQuality();
        }

    });


    el.completedPrompt.addEventListener("input", () => {

        updatePromptMeters();

        updateQuality();

    });


    // ===================================
    // SEND GEMINI OUTPUT TO V4
    // ===================================

    el.sendToCompressor.addEventListener("click", () => {

        const prompt = el.completedPrompt.value.trim();

        if (!prompt) {

            el.completionStatus.textContent =
                "Generate or enter a completed prompt first.";

            return;
        }


        el.promptInput.value = prompt;

        updatePromptMeters();


        el.statusMessage.textContent =
            "Prompt transferred to V4. Check the token estimate before compressing.";


        el.promptInput.scrollIntoView({

            behavior: "smooth",

            block: "center"

        });

    });


    // ===================================
    // V4 RESPONSE NORMALIZATION
    // ===================================

    function normalizeResult(raw, depth = 0) {

        if (depth > 7) {

            return {
                compressed: null
            };
        }


        if (typeof raw === "string") {

            return {
                compressed: raw
            };
        }


        if (Array.isArray(raw)) {

            if (
                typeof raw[0] === "string" &&
                raw[0].trim()
            ) {

                return {

                    compressed: raw[0],

                    original: raw[1],

                    compressedTokens: raw[2],

                    ratio: raw[3]

                };
            }


            for (const item of raw) {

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


        if (raw && typeof raw === "object") {

            if (raw.success === false) {

                throw new Error(
                    raw.error || "LLMLingua V4 rejected the prompt."
                );
            }


            const text =
                raw.compressed_prompt ??
                raw.compressed_text ??
                raw.compressed ??
                raw.output_text ??
                raw.generated_text ??
                raw.text;


            if (
                typeof text === "string" &&
                text.trim()
            ) {

                return {

                    compressed: text,

                    original:
                        raw.original_tokens ??
                        raw.original_token_count,

                    compressedTokens:
                        raw.compressed_tokens ??
                        raw.compressed_token_count,

                    ratio:
                        raw.compression_ratio ??
                        raw.ratio

                };
            }


            for (const key of [
                "data",
                "result",
                "output",
                "value"
            ]) {

                if (
                    raw[key] !== undefined &&
                    raw[key] !== raw
                ) {

                    const nested = normalizeResult(
                        raw[key],
                        depth + 1
                    );

                    if (
                        typeof nested.compressed === "string" &&
                        nested.compressed.trim()
                    ) {

                        return nested;
                    }
                }
            }
        }


        return {
            compressed: null
        };
    }


    // ===================================
    // PROMPT LIBRARY & HISTORY
    // ===================================

    function renderHistory() {

        el.historyList.replaceChildren();

        el.historyEmpty.hidden =
            history.length > 0;


        history.forEach((item) => {

            const card = document.createElement("article");

            card.className = "history-item";


            const info = document.createElement("div");

            info.className = "history-info";


            const title = document.createElement("strong");

            title.textContent =
                item.title || item.type || "Saved prompt";


            const meta = document.createElement("small");

            const date = item.createdAt
                ? new Date(item.createdAt).toLocaleString()
                : "";

            meta.textContent =
                `${item.type || "Prompt"} · ${date}`;


            info.append(title, meta);


            const actions = document.createElement("div");

            actions.className = "history-actions";


            // Load button

            const loadButton = document.createElement("button");

            loadButton.className = "small-button";

            loadButton.type = "button";

            loadButton.textContent = "Load";


            loadButton.addEventListener("click", () => {

                if (item.output) {

                    el.completedPrompt.value =
                        item.output;

                    updatePromptMeters();

                    updateQuality();
                }


                if (item.input) {

                    el.promptInput.value =
                        item.type === "V4 compression"
                            ? item.input
                            : item.input;

                    updatePromptMeters();
                }


                if (item.compressed) {

                    el.promptInput.value =
                        item.input || "";

                    el.compressedText.textContent =
                        item.compressed;

                    el.originalCompare.textContent =
                        item.input || "";

                    el.compressedCompare.textContent =
                        item.compressed;

                    el.emptyState.hidden = true;

                    el.resultContent.hidden = false;

                    el.resultBadge.textContent = "HISTORY";
                }


                document
                    .getElementById("workspace")
                    .scrollIntoView({
                        behavior: "smooth"
                    });


                showToast("History item loaded.");

            });


            // Export button

            const exportButton = document.createElement("button");

            exportButton.className = "text-button";

            exportButton.type = "button";

            exportButton.textContent = "Export";


            exportButton.addEventListener("click", () => {

                const content =
                    item.compressed ||
                    item.output ||
                    item.input ||
                    "";

                downloadFile(
                    `${safeFilename(item.title)}.txt`,
                    content
                );

            });


            // Delete button

            const deleteButton = document.createElement("button");

            deleteButton.className = "text-button danger-text";

            deleteButton.type = "button";

            deleteButton.textContent = "Delete";


            deleteButton.addEventListener("click", () => {

                history = history.filter(
                    (entry) => entry.id !== item.id
                );

                persistHistory();

            });


            actions.append(
                loadButton,
                exportButton,
                deleteButton
            );

            card.append(info, actions);

            el.historyList.append(card);

        });

    }


    // Save prompt

    el.savePromptBtn.addEventListener("click", () => {

        const output = el.completedPrompt.value.trim();

        if (!output) {

            showToast(
                "Enter or generate a prompt before saving."
            );

            return;
        }


        addHistory({

            type: "Saved prompt",

            title: output.slice(0, 72),

            input: el.roughPrompt.value.trim(),

            output,

            saved: true

        });


        showToast(
            "Prompt saved to your local library."
        );

    });


    // Clear history

    el.clearHistoryBtn.addEventListener("click", () => {

        if (!history.length) return;

        if (!window.confirm(
            "Clear all locally stored prompt history and saved prompts?"
        )) return;


        history = [];

        persistHistory();

        showToast("Local prompt history cleared.");

    });


    // ===================================
    // ANALYTICS
    // ===================================

    function renderAnalytics() {

        const compressions = history.filter(
            (item) =>
                item.type === "V4 compression" &&
                item.compressed
        );


        const savedPrompts = history.filter(
            (item) =>
                item.saved ||
                item.type === "Saved prompt"
        );


        let tokenSavings = 0;

        let reductions = [];


        compressions.forEach((item) => {

            const before =
                estimatedTokens(item.input || "");

            const after =
                estimatedTokens(item.compressed || "");


            tokenSavings += Math.max(
                0,
                before - after
            );


            if (before > 0) {

                reductions.push(
                    Math.max(
                        0,
                        (before - after) / before * 100
                    )
                );

            }

        });


        const average = reductions.length
            ? reductions.reduce((a, b) => a + b, 0) / reductions.length
            : 0;


        el.analyticsRuns.textContent =
            formatNumber(compressions.length);

        el.analyticsTokensSaved.textContent =
            formatNumber(tokenSavings);

        el.analyticsAvgReduction.textContent =
            `${average.toFixed(1)}%`;

        el.analyticsSavedPrompts.textContent =
            formatNumber(savedPrompts.length);

    }


    // ===================================
    // EXPORT COMPLETED PROMPT
    // ===================================

    el.downloadCompletedTxt.addEventListener("click", () => {

        const text =
            el.completedPrompt.value.trim();

        if (!text) {

            return showToast(
                "There is no completed prompt to export."
            );
        }


        downloadFile(
            "completed-prompt.txt",
            text
        );

    });


    el.downloadCompletedMd.addEventListener("click", () => {

        const text =
            el.completedPrompt.value.trim();

        if (!text) {

            return showToast(
                "There is no completed prompt to export."
            );
        }


        downloadFile(

            "completed-prompt.md",

            `# Completed Prompt\n\n${text}\n`,

            "text/markdown;charset=utf-8"

        );

    });


    // ===================================
    // EXPORT COMPRESSED PROMPT
    // ===================================

    el.downloadCompressedTxt.addEventListener("click", () => {

        const text =
            el.compressedText.textContent.trim();

        if (!text) {

            return showToast(
                "There is no compressed prompt to export."
            );
        }


        downloadFile(
            "compressed-prompt.txt",
            text
        );

    });


    // ===================================
    // EXPORT COMPARISON REPORT
    // ===================================

    el.downloadReportBtn.addEventListener("click", () => {

        if (!lastCompression) {

            return showToast(
                "Run a compression first."
            );
        }


        const report = [

            "# LLMLingua V4 Compression Report",

            `Date: ${new Date(lastCompression.createdAt).toLocaleString()}`,

            `Target reduction: ${lastCompression.targetReduction}%`,

            "",

            "## Original prompt",

            lastCompression.input,

            "",

            "## Compressed prompt",

            lastCompression.compressed,

            "",

            "## Estimates",

            `Original tokens (approx.): ${estimatedTokens(lastCompression.input)}`,

            `Compressed tokens (approx.): ${estimatedTokens(lastCompression.compressed)}`

        ].join("\n");


        downloadFile(
            "v4-compression-report.md",
            report,
            "text/markdown;charset=utf-8"
        );

    });


    // ===================================
    // V4 COMPRESSION
    // ===================================

    el.compressBtn.addEventListener("click", async () => {

        const prompt =
            el.promptInput.value.trim();

        const targetReduction =
            Number(el.compressionRange.value);


        if (!prompt) {

            el.statusMessage.textContent =
                "Please enter a prompt to compress.";

            return;
        }


        el.compressBtn.disabled = true;

        el.buttonLabel.textContent =
            "Compressing...";

        el.statusMessage.textContent =
            "Connecting to LLMLingua V4...";

        el.resultBadge.textContent =
            "PROCESSING";


        try {

            const response = await fetch("/api/compress", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({

                    prompt,

                    target_reduction: targetReduction

                })

            });


            const data =
                await getJSONResponse(response);


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Compression failed."
                );
            }


            // Detect errors returned by the Hugging Face Space.

            if (
                data.data &&
                typeof data.data === "object" &&
                data.data.success === false
            ) {

                throw new Error(
                    data.data.error ||
                    "The Hugging Face Space rejected the prompt."
                );
            }


            if (
                data.data &&
                data.data.data &&
                data.data.data.success === false
            ) {

                throw new Error(
                    data.data.data.error ||
                    "The Hugging Face Space rejected the prompt."
                );
            }


            console.log(
                "Complete V4 response:",
                data
            );


            const result =
                normalizeResult(data.data);


            if (
                typeof result.compressed !== "string" ||
                !result.compressed.trim()
            ) {

                console.error(
                    "Unexpected V4 response:",
                    data
                );

                throw new Error(
                    "V4 returned an unexpected response format. Inspect the complete V4 response in the browser console."
                );
            }


            const compressed =
                result.compressed.trim();


            // Display output

            el.compressedText.textContent =
                compressed;


            // Statistics

            el.originalTokens.textContent =
                result.original ?? "—";

            el.compressedTokens.textContent =
                result.compressedTokens ?? "—";

            el.compressionRatio.textContent =
                result.ratio ?? "—";


            // Before/after comparison

            el.originalCompare.textContent =
                prompt;

            el.compressedCompare.textContent =
                compressed;


            const beforeEstimate =
                estimatedTokens(prompt);

            const afterEstimate =
                estimatedTokens(compressed);

            const savings = beforeEstimate > 0
                ? Math.max(
                    0,
                    (beforeEstimate - afterEstimate) / beforeEstimate * 100
                )
                : 0;


            el.comparisonSavings.textContent =
                `Approx. ${savings.toFixed(1)}% shorter by characters`;


            // Update interface

            el.emptyState.hidden = true;

            el.resultContent.hidden = false;

            el.resultBadge.textContent =
                "COMPLETED";

            el.statusMessage.textContent =
                "Prompt compressed successfully using LLMLingua V4.";

            el.copyStatus.textContent = "";


            // Store successful compression

            lastCompression = {

                input: prompt,

                compressed,

                targetReduction,

                createdAt: new Date().toISOString()

            };


            addHistory({

                type: "V4 compression",

                title: prompt.slice(0, 72),

                input: prompt,

                compressed,

                targetReduction,

                saved: false

            });

        } catch (error) {

            console.error(
                "Compression error:",
                error
            );

            el.statusMessage.textContent =
                error.message;

            el.resultBadge.textContent =
                "ERROR";

        } finally {

            el.compressBtn.disabled = false;

            el.buttonLabel.textContent =
                "⚡ Compress with V4";

        }

    });


    // ===================================
    // COPY COMPRESSED PROMPT
    // ===================================

    el.copyButton.addEventListener("click", async () => {

        try {

            await navigator.clipboard.writeText(
                el.compressedText.textContent
            );

            el.copyStatus.textContent =
                "Copied!";

        } catch (error) {

            el.copyStatus.textContent =
                "Unable to copy. Select the text and copy manually.";

        }

    });


    // ===================================
    // CLEAR COMPRESSOR
    // ===================================

    el.clearButton.addEventListener("click", () => {

        el.promptInput.value = "";

        el.compressedText.textContent = "";

        el.originalTokens.textContent = "—";

        el.compressedTokens.textContent = "—";

        el.compressionRatio.textContent = "—";

        el.originalCompare.textContent = "";

        el.compressedCompare.textContent = "";

        el.comparisonSavings.textContent =
            "Local estimate";

        el.resultContent.hidden = true;

        el.emptyState.hidden = false;

        el.resultBadge.textContent =
            "WAITING";

        el.statusMessage.textContent = "";

        el.copyStatus.textContent = "";

        el.tokenWarning.hidden = true;

        lastCompression = null;

        updatePromptMeters();

    });


    // ===================================
    // COMPRESSION RANGE
    // ===================================

    el.compressionRange.addEventListener("change", () => {

        el.rangeValue.textContent =
            `${el.compressionRange.value}%`;

    });


    el.compressionRange.addEventListener("input", () => {

        el.rangeValue.textContent =
            `${el.compressionRange.value}%`;

    });


    el.promptInput.addEventListener(
        "input",
        updatePromptMeters
    );


    // ===================================
    // DARK / LIGHT THEME
    // ===================================

    function applyTheme(theme) {

        document.body.classList.toggle(
            "dark-theme",
            theme === "dark"
        );


        el.themeToggle.textContent =
            theme === "dark"
                ? "☀️ Light"
                : "🌙 Dark";


        try {

            localStorage.setItem(
                THEME_KEY,
                theme
            );

        } catch (error) {
            // Theme preference is optional.
        }

    }


    let initialTheme = "light";

    try {

        initialTheme =
            localStorage.getItem(THEME_KEY) || "light";

    } catch (error) {
        // Use the light theme if storage is unavailable.
    }


    applyTheme(initialTheme);


    el.themeToggle.addEventListener("click", () => {

        applyTheme(
            document.body.classList.contains("dark-theme")
                ? "light"
                : "dark"
        );

    });


    // ===================================
    // INITIAL RENDER
    // ===================================

    updatePromptMeters();

    updateQuality();

    renderHistory();

    renderAnalytics();

});
