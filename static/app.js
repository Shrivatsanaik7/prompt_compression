document.addEventListener("DOMContentLoaded", () => {

    "use strict";


    // ==================================================
    // CONFIGURATION
    // ==================================================

    const $ = (id) => document.getElementById(id);

    const STORAGE_KEY = "promptVault.library.v1";

    const THEME_KEY = "promptVault.theme.v1";

    const MAX_HISTORY = 50;

    const TOKEN_LIMIT = 512;

    const VARIATION_SEPARATOR = "[[PROMPT_VARIATION]]";


    // ==================================================
    // ELEMENT REFERENCES
    // ==================================================

    const el = {

        rough: $("roughPrompt"),
        completed: $("completedPrompt"),

        completeBtn: $("completePromptBtn"),
        completeBtnText: $("completeButtonText"),
        completeStatus: $("completionStatus"),

        template: $("templateSelect"),
        applyTemplate: $("applyTemplateBtn"),

        roughTokens: $("roughTokenCount"),
        completedTokens: $("completedTokenCount"),
        completedWords: $("completedWordCount"),

        qualityScore: $("qualityScore"),
        qualityBar: $("qualityBar"),
        qualityFeedback: $("qualityFeedback"),

        sendToCompressor: $("sendToCompressor"),

        savePrompt: $("savePromptBtn"),

        downloadCompletedTxt: $("downloadCompletedTxt"),
        downloadCompletedMd: $("downloadCompletedMd"),

        promptInput: $("promptInput"),

        inputTokens: $("inputTokenCount"),
        inputWords: $("inputWordCount"),

        tokenWarning: $("tokenWarning"),

        fitPromptBtn: $("fitPromptBtn"),
        undoFitBtn: $("undoFitBtn"),
        fitStatus: $("fitStatus"),

        compressionRange: $("compressionRange"),
        rangeValue: $("rangeValue"),

        compressBtn: $("compressBtn"),

        compressLabel:
            document.querySelector("#compressBtn .button-label"),

        statusMessage: $("statusMessage"),
        resultBadge: $("resultBadge"),

        emptyState: $("emptyState"),
        resultContent: $("resultContent"),

        compressedText: $("compressedText"),

        originalTokens: $("originalTokens"),
        compressedTokens: $("compressedTokens"),
        ratio: $("compressionRatio"),

        originalCompare: $("originalCompare"),
        compressedCompare: $("compressedCompare"),

        comparisonSavings: $("comparisonSavings"),

        copyButton: $("copyButton"),
        copyStatus: $("copyStatus"),

        clearButton: $("clearButton"),

        downloadCompressed: $("downloadCompressedTxt"),
        downloadReport: $("downloadReportBtn"),

        toolInput: $("toolPromptInput"),
        toolTokens: $("toolPromptTokens"),
        toolWords: $("toolPromptWords"),

        toolStatus: $("toolStatus"),

        language: $("translateLanguage"),

        useRough: $("useRoughSource"),
        useCompleted: $("useCompletedSource"),
        useCompressor: $("useCompressorSource"),

        refreshToolSource: $("refreshToolSource"),

        toolResultsPanel: $("toolResultsPanel"),
        toolResultsTitle: $("toolResultsTitle"),

        singleResultWrap: $("singleToolResultWrap"),
        singleResult: $("singleToolResult"),

        variationResults: $("variationResults"),

        useToolCompleted: $("useToolResultCompleted"),
        useToolCompressor: $("useToolResultCompressor"),

        copyToolResult: $("copyToolResult"),

        historyList: $("historyList"),
        historyEmpty: $("historyEmpty"),
        clearHistory: $("clearHistoryBtn"),

        analyticsRuns: $("analyticsRuns"),
        analyticsSaved: $("analyticsTokensSaved"),
        analyticsAvg: $("analyticsAvgReduction"),
        analyticsPrompts: $("analyticsSavedPrompts"),

        themeToggle: $("themeToggle"),

        toast: $("toast")

    };


    // ==================================================
    // PROMPT TEMPLATES
    // ==================================================

    const templates = {

        robotics:
            "Build a robotics project using ROS 2. Describe the robot hardware, sensors, actuators, coordinate frames, ROS nodes, topics, control architecture, safety requirements, simulation/testing approach and expected behavior. Specify implementation steps and measurable acceptance criteria.",

        computerVision:
            "Build a computer vision application using Python and OpenCV. Specify the input source, detection or recognition task, model/algorithm, preprocessing, real-time performance requirements, output visualization, evaluation metrics, error handling and implementation steps.",

        machineLearning:
            "Build a machine learning project using Python and scikit-learn. Define the prediction task, dataset requirements, preprocessing, feature engineering, train/validation/test split, candidate algorithms, evaluation metrics, baseline and reproducible implementation steps.",

        deepLearning:
            "Build a deep learning project using Python and PyTorch or TensorFlow. Define the task, dataset, model architecture, loss function, optimizer, training configuration, validation strategy, evaluation metrics, hardware constraints, checkpointing and inference workflow.",

        webDevelopment:
            "Build a full-stack web application. Specify target users, core workflows, frontend, backend, API contracts, database schema, authentication requirements, validation, error handling, security, deployment and acceptance criteria.",

        python:
            "Build a Python application. Define its purpose, user inputs and outputs, modules, data structures, libraries, validation rules, exception handling, configuration, tests, documentation and step-by-step implementation plan.",

        dataAnalytics:
            "Create a data analytics project using Python, Pandas and visualization tools. Define the business questions, data sources, cleaning steps, exploratory analysis, metrics, visualizations, limitations, reproducible workflow and expected insights."

    };


    // ==================================================
    // STATE
    // ==================================================

    let history = loadHistory();

    let lastCompression = null;

    let lastToolOutput = "";

    let toastTimer = null;

    let activeSource = "completed";

    let originalBeforeFit = null;


    // ==================================================
    // GENERAL HELPERS
    // ==================================================

    function showToast(message) {

        el.toast.textContent = message;

        el.toast.classList.add("visible");

        clearTimeout(toastTimer);

        toastTimer = setTimeout(
            () => el.toast.classList.remove("visible"),
            2600
        );

    }


    function countWords(text) {

        const value = (text || "").trim();

        return value ? value.split(/\s+/).length : 0;

    }


    // Browser-side estimate only.
    // It is not LLMLingua's exact tokenizer.

    function estimateTokens(text) {

        const value = (text || "").trim();

        return value ? Math.ceil(value.length / 4) : 0;

    }


    function fmt(value) {

        return new Intl.NumberFormat().format(
            Math.max(0, Math.round(Number(value) || 0))
        );

    }


    // ==================================================
    // LOCAL STORAGE
    // ==================================================

    function loadHistory() {

        try {

            const value = JSON.parse(
                localStorage.getItem(STORAGE_KEY) || "[]"
            );

            return Array.isArray(value) ? value : [];

        } catch (error) {

            console.warn(
                "Could not read prompt library",
                error
            );

            return [];

        }

    }


    function saveHistory() {

        try {

            history = history.slice(0, MAX_HISTORY);

            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(history)
            );

        } catch (error) {

            showToast(
                "Browser storage is full. Export prompts you want to keep."
            );

        }

        renderHistory();

        renderAnalytics();

    }


    function addHistory(entry) {

        history.unshift({

            id:
                `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,

            createdAt: new Date().toISOString(),

            ...entry

        });

        saveHistory();

    }


    // ==================================================
    // DOWNLOAD
    // ==================================================

    function downloadFile(
        filename,
        content,
        type = "text/plain;charset=utf-8"
    ) {

        const blob = new Blob(
            [content],
            { type }
        );

        const url = URL.createObjectURL(blob);

        const anchor = document.createElement("a");

        anchor.href = url;

        anchor.download = filename;

        document.body.appendChild(anchor);

        anchor.click();

        anchor.remove();

        setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );

    }


    function safeName(text) {

        return (
            text || "prompt"
        )
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 45) || "prompt";

    }


    // ==================================================
    // JSON RESPONSE HANDLER
    // ==================================================

    async function getJSONResponse(response) {

        const contentType =
            response.headers.get("content-type") || "";

        const responseText = await response.text();


        if (!contentType.includes("application/json")) {

            console.error(
                "Non-JSON response",
                response.status,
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
                "Invalid JSON response",
                responseText
            );

            throw new Error(
                "Server returned invalid JSON."
            );

        }

    }


    // ==================================================
    // TOKEN COUNTERS
    // ==================================================

    function updateMeters() {

        const rough = el.rough.value;

        const completed = el.completed.value;

        const input = el.promptInput.value;

        const inputEstimate = estimateTokens(input);


        el.roughTokens.textContent =
            `~${fmt(estimateTokens(rough))} tokens`;

        el.completedTokens.textContent =
            `~${fmt(estimateTokens(completed))} tokens`;

        el.completedWords.textContent =
            `${fmt(countWords(completed))} words`;

        el.inputTokens.textContent =
            `~${fmt(inputEstimate)} / ${TOKEN_LIMIT} tokens`;

        el.inputWords.textContent =
            `${fmt(countWords(input))} words`;


        el.tokenWarning.hidden =
            !input || inputEstimate < 450;


        if (input && inputEstimate >= TOKEN_LIMIT) {

            el.tokenWarning.textContent =
                `This prompt may exceed V4's 512-token limit (rough estimate: ${inputEstimate}). Use Auto-fit to shorten it.`;

            el.tokenWarning.classList.add("warning-high");

        }

        else if (input && inputEstimate >= 450) {

            el.tokenWarning.textContent =
                `This prompt is approaching V4's token limit (rough estimate: ${inputEstimate}). Consider using Auto-fit.`;

            el.tokenWarning.classList.remove("warning-high");

        }

        else {

            el.tokenWarning.textContent = "";

            el.tokenWarning.classList.remove("warning-high");

        }

    }


    function updateToolMeters() {

        el.toolTokens.textContent =
            `~${fmt(estimateTokens(el.toolInput.value))} tokens`;

        el.toolWords.textContent =
            `${fmt(countWords(el.toolInput.value))} words`;

    }


    // ==================================================
    // PROMPT QUALITY ANALYZER
    // ==================================================

    function evaluatePrompt(text) {

        const value = (text || "").trim();

        if (!value) {

            return {

                score: 0,

                feedback: "Add a prompt to see its quality estimate."

            };

        }


        const checks = [

            [
                /(build|create|develop|design|implement|analyze|classify|detect|train|deploy|write|generate|optimize)/i,
                15,
                "a clear action"
            ],

            [
                /(python|javascript|java|c\+\+|ros ?2|opencv|yolo|pytorch|tensorflow|scikit-learn|react|flask|sql|gazebo|arduino|esp32|api)/i,
                20,
                "technologies or tools"
            ],

            [
                /(output|deliverable|result|dashboard|report|interface|application|system|model|prototype)/i,
                15,
                "an expected output"
            ],

            [
                /(constraint|accuracy|latency|memory|performance|edge case|validation|security|budget|real.time|must|should|limit)/i,
                15,
                "constraints or success criteria"
            ],

            [
                /(step|phase|workflow|implementation|pipeline|architecture|requirements)/i,
                15,
                "implementation detail"
            ],

            [
                /(\d|using|with|for|from|to)/i,
                10,
                "specific details"
            ]

        ];


        let score = 0;

        const missing = [];


        checks.forEach(([regex, points, label]) => {

            if (regex.test(value)) {

                score += points;

            }

            else {

                missing.push(label);

            }

        });


        const wordCount = countWords(value);

        score +=
            wordCount >= 35
                ? 10
                : wordCount >= 15
                    ? 7
                    : wordCount >= 7
                        ? 4
                        : 0;


        score = Math.min(100, score);


        let feedback = missing.length
            ? `Consider adding ${missing.slice(0, 3).join(", ")}.`
            : "Good coverage of goals, tools, outputs and implementation details.";


        if (wordCount < 8) {

            feedback =
                "Add context: goal, tools, expected result and constraints.";

        }


        if (wordCount > 400) {

            feedback =
                "This prompt is long. Remove repetition and keep the essential requirements.";

        }


        return {

            score,

            feedback

        };

    }


    function updateQuality() {

        const text =
            el.completed.value.trim() ||
            el.rough.value.trim();


        const result = evaluatePrompt(text);


        el.qualityScore.textContent =
            text ? `${result.score} / 100` : "— / 100";


        el.qualityBar.style.width =
            `${result.score}%`;


        el.qualityFeedback.textContent =
            result.feedback;


        el.qualityBar.classList.toggle(
            "quality-mid",
            result.score >= 45 && result.score < 75
        );


        el.qualityBar.classList.toggle(
            "quality-low",
            result.score < 45
        );

    }


    // ==================================================
    // TEMPLATES
    // ==================================================

    el.applyTemplate.addEventListener("click", () => {

        const key = el.template.value;

        if (!key || !templates[key]) {

            return showToast(
                "Choose a project template first."
            );

        }


        el.rough.value = templates[key];

        updateMeters();

        updateQuality();

        el.rough.focus();

        showToast(
            "Template inserted into your project idea."
        );

    });


    // ==================================================
    // EXISTING GEMINI COMPLETION
    // ==================================================

    el.completeBtn.addEventListener("click", async () => {

        const prompt = el.rough.value.trim();


        if (!prompt) {

            el.completeStatus.textContent =
                "Please enter your project idea.";

            return;

        }


        el.completeBtn.disabled = true;

        el.completeBtnText.textContent =
            "Generating...";

        el.completeStatus.textContent =
            "Connecting to Gemini...";


        try {

            const response = await fetch(
                "/api/complete",
                {

                    method: "POST",

                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRFToken": document.querySelector('meta[name="csrf-token"]').content
                    },

                    body: JSON.stringify({
                        prompt
                    })

                }
            );


            const data =
                await getJSONResponse(response);


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Gemini completion failed."
                );

            }


            el.completed.value =
                data.completed_prompt || "";


            updateMeters();

            updateQuality();


            el.completeStatus.textContent =
                "Prompt completed successfully using Gemini.";


            addHistory({

                type: "Gemini completion",

                title: prompt.slice(0, 76),

                input: prompt,

                output: el.completed.value,

                saved: false

            });


            if (activeSource === "completed") {

                el.toolInput.value =
                    el.completed.value;

                updateToolMeters();

            }

        }

        catch (error) {

            console.error(
                "Gemini completion error",
                error
            );

            el.completeStatus.textContent =
                error.message;

        }

        finally {

            el.completeBtn.disabled = false;

            el.completeBtnText.textContent =
                "✦ Complete prompt with Gemini";

        }

    });


    el.rough.addEventListener("input", () => {

        updateMeters();

        if (!el.completed.value.trim()) {

            updateQuality();

        }

    });


    el.completed.addEventListener("input", () => {

        updateMeters();

        updateQuality();


        if (activeSource === "completed") {

            el.toolInput.value =
                el.completed.value;

            updateToolMeters();

        }

    });


    // ==================================================
    // SEND GEMINI OUTPUT TO V4
    // ==================================================

    el.sendToCompressor.addEventListener("click", () => {

        const prompt = el.completed.value.trim();


        if (!prompt) {

            return showToast(
                "Generate or enter a completed prompt first."
            );

        }


        el.promptInput.value = prompt;

        updateMeters();


        el.statusMessage.textContent =
            "Prompt transferred to V4. Review the token estimate before compressing.";


        el.promptInput.scrollIntoView({

            behavior: "smooth",

            block: "center"

        });

    });


    // ==================================================
    // TOOLKIT SOURCE SELECTOR
    // ==================================================

    function getSourceValue(source = activeSource) {

        if (source === "rough") {

            return el.rough.value;

        }

        if (source === "compressor") {

            return el.promptInput.value;

        }

        return el.completed.value;

    }


    function setSource(source) {

        activeSource = source;


        const map = {

            rough: el.useRough,

            completed: el.useCompleted,

            compressor: el.useCompressor

        };


        Object.entries(map).forEach(
            ([key, button]) => {

                button.classList.toggle(
                    "active",
                    key === source
                );

            }
        );


        el.toolInput.value =
            getSourceValue(source);

        updateToolMeters();

    }


    el.useRough.addEventListener(
        "click",
        () => setSource("rough")
    );


    el.useCompleted.addEventListener(
        "click",
        () => setSource("completed")
    );


    el.useCompressor.addEventListener(
        "click",
        () => setSource("compressor")
    );


    el.refreshToolSource.addEventListener(
        "click",
        () => setSource(activeSource)
    );


    el.toolInput.addEventListener(
        "input",
        updateToolMeters
    );


    // ==================================================
    // PROMPT TOOL RESULTS
    // ==================================================

    function showSingleToolResult(title, result) {

        lastToolOutput = result;

        el.toolResultsPanel.hidden = false;

        el.toolResultsTitle.textContent =
            title;

        el.singleResultWrap.hidden = false;

        el.variationResults.hidden = true;

        el.singleResult.value = result;


        el.toolResultsPanel.scrollIntoView({

            behavior: "smooth",

            block: "nearest"

        });

    }


    function parseVariations(text) {

        let parts = text
            .split(VARIATION_SEPARATOR)
            .map(part => part.trim())
            .filter(Boolean);


        if (parts.length < 2) {

            parts = text
                .split(/\n\s*(?:Variation|Version|Option)\s*[123]\s*[:.\-]?\s*\n/i)
                .map(part => part.trim())
                .filter(Boolean);

        }


        if (parts.length < 2) {

            return [text.trim()];

        }


        return parts.slice(0, 3);

    }


    function renderVariations(variations) {

        lastToolOutput = variations.join(
            `\n\n${VARIATION_SEPARATOR}\n\n`
        );


        el.toolResultsPanel.hidden = false;

        el.toolResultsTitle.textContent =
            "Three prompt variations";

        el.singleResultWrap.hidden = true;

        el.variationResults.hidden = false;

        el.variationResults.replaceChildren();


        variations.forEach((variation, index) => {

            const card = document.createElement("article");

            card.className = "variation-card";


            const heading = document.createElement("div");

            heading.className = "variation-heading";


            const label = document.createElement("strong");

            label.textContent =
                `VERSION 0${index + 1}`;


            const useButton = document.createElement("button");

            useButton.type = "button";

            useButton.className =
                "small-outline-button";

            useButton.textContent =
                "Use this version";


            useButton.addEventListener("click", () => {

                showSingleToolResult(
                    `Variation ${index + 1}`,
                    variation
                );

                showToast(
                    `Variation ${index + 1} selected.`
                );

            });


            heading.append(label, useButton);


            const body = document.createElement("p");

            body.textContent = variation;


            card.append(heading, body);

            el.variationResults.append(card);

        });

    }


    // ==================================================
    // GEMINI PROMPT TOOLS + AUTO-FIT
    // ==================================================

    async function runPromptTool(action) {

        const isFit = action === "fit";


        const prompt = (

            isFit
                ? el.promptInput.value
                : el.toolInput.value

        ).trim();


        if (!prompt) {

            const message =
                "Enter a prompt before using this tool.";


            if (isFit) {

                el.fitStatus.textContent = message;

            } else {

                el.toolStatus.textContent = message;

            }

            return;

        }


        const labels = {

            improve: "Prompt Improver",

            shorten: "Prompt Shortener",

            translate: `Prompt Translator · ${el.language.value}`,

            variations: "Prompt Variations",

            fit: "Auto-fit to V4"

        };


        const buttons = [

            ...document.querySelectorAll("[data-tool-action]"),

            el.fitPromptBtn

        ];


        buttons.forEach(button => {

            button.disabled = true;

        });


        if (isFit) {

            el.fitStatus.textContent =
                "Gemini is shortening your prompt for V4...";

            el.fitPromptBtn.textContent =
                "Fitting...";

        }

        else {

            el.toolStatus.textContent =
                `${labels[action]} is working with Gemini...`;

        }


        try {

            const payload = {

                action,

                prompt

            };


            if (action === "translate") {

                payload.language =
                    el.language.value;

            }


            const response = await fetch(
                "/api/prompt-tools",
                {

                    method: "POST",

                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRFToken": document.querySelector('meta[name="csrf-token"]').content
                    },

                    body: JSON.stringify(payload)

                }
            );


            const data =
                await getJSONResponse(response);


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || `${labels[action]} failed.`
                );

            }


            const result =
                (data.result || "").trim();


            if (!result) {

                throw new Error(
                    "Gemini returned an empty result."
                );

            }


            // AUTO-FIT

            if (isFit) {

                originalBeforeFit = prompt;

                el.promptInput.value = result;

                updateMeters();

                el.undoFitBtn.hidden = false;


                const estimated =
                    estimateTokens(result);


                el.fitStatus.textContent =
                    `Prompt shortened. Browser estimate: ~${estimated} tokens. The V4 model performs the exact tokenizer check.`;


                addHistory({

                    type: "V4 auto-fit",

                    title: prompt.slice(0, 76),

                    input: prompt,

                    output: result,

                    saved: false

                });


                showToast(
                    "Prompt shortened for V4. Review it before compression."
                );

            }


            // VARIATIONS

            else if (action === "variations") {

                renderVariations(
                    parseVariations(result)
                );

                el.toolStatus.textContent =
                    `${labels[action]} completed successfully.`;


                addHistory({

                    type: labels[action],

                    title: prompt.slice(0, 76),

                    input: prompt,

                    output: result,

                    saved: false

                });

            }


            // OTHER SINGLE RESULTS

            else {

                showSingleToolResult(
                    labels[action],
                    result
                );


                el.toolStatus.textContent =
                    `${labels[action]} completed successfully.`;


                addHistory({

                    type: labels[action],

                    title: prompt.slice(0, 76),

                    input: prompt,

                    output: result,

                    saved: false

                });

            }

        }

        catch (error) {

            console.error(
                `${action} prompt tool error`,
                error
            );


            if (isFit) {

                el.fitStatus.textContent =
                    error.message;

            }

            else {

                el.toolStatus.textContent =
                    error.message;

            }

        }

        finally {

            buttons.forEach(button => {

                button.disabled = false;

            });


            el.fitPromptBtn.textContent =
                "✂ Auto-fit to V4";

        }

    }


    document
        .querySelectorAll("[data-tool-action]")
        .forEach(button => {

            button.addEventListener(
                "click",
                () => runPromptTool(button.dataset.toolAction)
            );

        });


    el.fitPromptBtn.addEventListener(
        "click",
        () => runPromptTool("fit")
    );


    // ==================================================
    // UNDO AUTO-FIT
    // ==================================================

    el.undoFitBtn.addEventListener("click", () => {

        if (originalBeforeFit === null) {

            return;

        }


        el.promptInput.value =
            originalBeforeFit;


        originalBeforeFit = null;

        el.undoFitBtn.hidden = true;


        el.fitStatus.textContent =
            "Original prompt restored.";


        updateMeters();

        showToast(
            "Original prompt restored."
        );

    });


    // ==================================================
    // TOOL RESULT ACTIONS
    // ==================================================

    el.useToolCompleted.addEventListener("click", () => {

        const value =
            el.singleResult.value.trim();


        if (!value) {

            return showToast(
                "No tool output to use."
            );

        }


        el.completed.value = value;

        updateMeters();

        updateQuality();

        setSource("completed");


        el.completeStatus.textContent =
            "Prompt tool output loaded into completed prompt editor.";


        showToast(
            "Loaded into completed prompt."
        );

    });


    el.useToolCompressor.addEventListener("click", () => {

        const value =
            el.singleResult.value.trim();


        if (!value) {

            return showToast(
                "No tool output to send."
            );

        }


        el.promptInput.value = value;

        updateMeters();


        el.statusMessage.textContent =
            "Prompt tool output sent to V4 input.";


        el.promptInput.scrollIntoView({

            behavior: "smooth",

            block: "center"

        });


        showToast(
            "Sent to V4 input."
        );

    });


    el.copyToolResult.addEventListener("click", async () => {

        try {

            await navigator.clipboard.writeText(
                el.singleResult.value
            );

            showToast(
                "Tool result copied."
            );

        }

        catch (error) {

            showToast(
                "Clipboard unavailable. Select and copy manually."
            );

        }

    });


    // ==================================================
    // V4 RESPONSE ERROR DETECTION
    // ==================================================

    function findNestedError(value, depth = 0) {

        if (depth > 7 || value == null) {

            return null;

        }


        if (Array.isArray(value)) {

            for (const item of value) {

                const found = findNestedError(
                    item,
                    depth + 1
                );

                if (found) {

                    return found;

                }

            }

            return null;

        }


        if (typeof value === "object") {

            if (value.success === false || value.error) {

                return (
                    value.error ||
                    "LLMLingua V4 rejected this prompt."
                );

            }


            for (const key of [
                "data",
                "result",
                "output",
                "value"
            ]) {

                if (value[key] !== undefined) {

                    const found = findNestedError(
                        value[key],
                        depth + 1
                    );

                    if (found) {

                        return found;

                    }

                }

            }

        }


        return null;

    }


    // ==================================================
    // FIND COMPRESSED TEXT
    // ==================================================

    function findCompressedOutput(value, depth = 0) {

        if (depth > 7 || value == null) {

            return null;

        }


        if (typeof value === "string") {

            return value.trim()
                ? value
                : null;

        }


        if (Array.isArray(value)) {

            for (const item of value) {

                const found = findCompressedOutput(
                    item,
                    depth + 1
                );

                if (found) {

                    return found;

                }

            }

            return null;

        }


        if (typeof value === "object") {

            const knownKeys = [

                "compressed_prompt",

                "compressed_text",

                "compressed",

                "output_text",

                "generated_text",

                "text"

            ];


            for (const key of knownKeys) {

                if (
                    typeof value[key] === "string" &&
                    value[key].trim()
                ) {

                    return value[key];

                }

            }


            for (const key of [
                "data",
                "result",
                "output",
                "value"
            ]) {

                if (value[key] !== undefined) {

                    const found = findCompressedOutput(
                        value[key],
                        depth + 1
                    );

                    if (found) {

                        return found;

                    }

                }

            }

        }


        return null;

    }


    // ==================================================
    // FIND TOKEN STATISTICS
    // ==================================================

    function findStat(value, keys, depth = 0) {

        if (depth > 6 || value == null) {

            return undefined;

        }


        if (Array.isArray(value)) {

            for (const item of value) {

                const found = findStat(
                    item,
                    keys,
                    depth + 1
                );

                if (found !== undefined) {

                    return found;

                }

            }

            return undefined;

        }


        if (typeof value === "object") {

            for (const key of keys) {

                if (
                    value[key] !== undefined &&
                    value[key] !== null
                ) {

                    return value[key];

                }

            }


            for (const key of [
                "data",
                "result",
                "output"
            ]) {

                const found = findStat(
                    value[key],
                    keys,
                    depth + 1
                );

                if (found !== undefined) {

                    return found;

                }

            }

        }


        return undefined;

    }


    // ==================================================
    // EXISTING LLMLINGUA V4 COMPRESSION
    // ==================================================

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

        el.compressLabel.textContent =
            "Compressing...";

        el.statusMessage.textContent =
            "Connecting to LLMLingua V4...";

        el.resultBadge.textContent =
            "PROCESSING";


        try {

            const response = await fetch(
                "/api/compress",
                {

                    method: "POST",

                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRFToken": document.querySelector('meta[name="csrf-token"]').content},

                    body: JSON.stringify({

                        prompt,

                        target_reduction: targetReduction

                    })

                }
            );


            const data =
                await getJSONResponse(response);


            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Compression failed."
                );

            }


            console.log(
                "Complete V4 response:",
                data
            );


            const nestedError =
                findNestedError(data.data);


            if (nestedError) {

                throw new Error(nestedError);

            }


            const compressed =
                findCompressedOutput(data.data);


            if (!compressed) {

                console.error(
                    "Unexpected V4 response:",
                    data
                );

                throw new Error(
                    "V4 returned an unexpected response format. The full response is logged in the browser console."
                );

            }


            // Output

            el.compressedText.textContent =
                compressed;


            // Stats

            el.originalTokens.textContent =

                findStat(
                    data.data,
                    [
                        "original_tokens",
                        "original_token_count"
                    ]
                ) ?? "—";


            el.compressedTokens.textContent =

                findStat(
                    data.data,
                    [
                        "compressed_tokens",
                        "compressed_token_count"
                    ]
                ) ?? "—";


            el.ratio.textContent =

                findStat(
                    data.data,
                    [
                        "compression_ratio",
                        "ratio"
                    ]
                ) ?? "—";


            // Before / after

            el.originalCompare.textContent =
                prompt;

            el.compressedCompare.textContent =
                compressed;


            const before =
                estimateTokens(prompt);

            const after =
                estimateTokens(compressed);


            const savings = before > 0
                ? Math.max(
                    0,
                    ((before - after) / before) * 100
                )
                : 0;


            el.comparisonSavings.textContent =
                `~${savings.toFixed(1)}% shorter (character estimate)`;


            el.emptyState.hidden = true;

            el.resultContent.hidden = false;

            el.resultBadge.textContent =
                "COMPLETED";

            el.statusMessage.textContent =
                "Prompt compressed successfully using LLMLingua V4.";

            el.copyStatus.textContent = "";


            lastCompression = {

                input: prompt,

                compressed,

                reduction: targetReduction,

                date: new Date().toISOString()

            };


            addHistory({

                type: "V4 compression",

                title: prompt.slice(0, 76),

                input: prompt,

                compressed,

                reduction: targetReduction,

                saved: false

            });

        }

        catch (error) {

            console.error(
                "Compression error:",
                error
            );


            el.statusMessage.textContent =
                error.message;

            el.resultBadge.textContent =
                "ERROR";

        }

        finally {

            el.compressBtn.disabled = false;

            el.compressLabel.textContent =
                "↯ Compress with V4";

        }

    });


    // ==================================================
    // COPY COMPRESSED PROMPT
    // ==================================================

    el.copyButton.addEventListener("click", async () => {

        try {

            await navigator.clipboard.writeText(
                el.compressedText.textContent
            );

            el.copyStatus.textContent =
                "Copied to clipboard.";

        }

        catch (error) {

            el.copyStatus.textContent =
                "Clipboard unavailable. Select and copy manually.";

        }

    });


    // ==================================================
    // CLEAR COMPRESSOR
    // ==================================================

    el.clearButton.addEventListener("click", () => {

        el.promptInput.value = "";

        el.compressedText.textContent = "";

        el.originalTokens.textContent = "—";

        el.compressedTokens.textContent = "—";

        el.ratio.textContent = "—";

        el.originalCompare.textContent = "";

        el.compressedCompare.textContent = "";

        el.comparisonSavings.textContent =
            "Local length estimate";

        el.resultContent.hidden = true;

        el.emptyState.hidden = false;

        el.resultBadge.textContent =
            "WAITING";

        el.statusMessage.textContent = "";

        el.copyStatus.textContent = "";

        el.tokenWarning.hidden = true;

        lastCompression = null;

        originalBeforeFit = null;

        el.fitStatus.textContent = "";

        el.undoFitBtn.hidden = true;

        updateMeters();

    });


    // ==================================================
    // COMPRESSION LEVEL
    // ==================================================

    el.compressionRange.addEventListener("input", () => {

        el.rangeValue.textContent =
            `${el.compressionRange.value}%`;

    });


    // ==================================================
    // EXPORT COMPLETED PROMPT
    // ==================================================

    el.downloadCompletedTxt.addEventListener("click", () => {

        const value =
            el.completed.value.trim();


        if (!value) {

            return showToast(
                "No completed prompt to download."
            );

        }


        downloadFile(
            "completed-prompt.txt",
            value
        );

    });


    el.downloadCompletedMd.addEventListener("click", () => {

        const value =
            el.completed.value.trim();


        if (!value) {

            return showToast(
                "No completed prompt to download."
            );

        }


        downloadFile(

            "completed-prompt.md",

            `# Completed prompt\n\n${value}\n`,

            "text/markdown;charset=utf-8"

        );

    });


    // ==================================================
    // EXPORT COMPRESSED PROMPT
    // ==================================================

    el.downloadCompressed.addEventListener("click", () => {

        const value =
            el.compressedText.textContent.trim();


        if (!value) {

            return showToast(
                "No compressed prompt to download."
            );

        }


        downloadFile(
            "compressed-prompt.txt",
            value
        );

    });


    // ==================================================
    // EXPORT COMPARISON REPORT
    // ==================================================

    el.downloadReport.addEventListener("click", () => {

        if (!lastCompression) {

            return showToast(
                "Run a V4 compression first."
            );

        }


        const report = [

            "# LLMLingua V4 Compression Report",

            `Date: ${new Date(lastCompression.date).toLocaleString()}`,

            `Selected reduction: ${lastCompression.reduction}%`,

            "",

            "## Original prompt",

            lastCompression.input,

            "",

            "## Compressed prompt",

            lastCompression.compressed,

            "",

            "## Browser-side estimates",

            `Original tokens: ${estimateTokens(lastCompression.input)}`,

            `Compressed tokens: ${estimateTokens(lastCompression.compressed)}`

        ].join("\n");


        downloadFile(

            "v4-compression-report.md",

            report,

            "text/markdown;charset=utf-8"

        );

    });


    // ==================================================
    // SAVE PROMPT
    // ==================================================

    el.savePrompt.addEventListener("click", () => {

        const prompt =
            el.completed.value.trim();


        if (!prompt) {

            return showToast(
                "Generate or enter a completed prompt first."
            );

        }


        addHistory({

            type: "Saved prompt",

            title: prompt.slice(0, 76),

            input: el.rough.value.trim(),

            output: prompt,

            saved: true

        });


        showToast(
            "Prompt saved in this browser's library."
        );

    });


    // ==================================================
    // PROMPT LIBRARY
    // ==================================================

    function renderHistory() {

        el.historyList.replaceChildren();

        el.historyEmpty.hidden =
            history.length > 0;


        history.forEach((item) => {

            const card =
                document.createElement("article");

            card.className =
                "library-item";


            const content =
                document.createElement("div");

            content.className =
                "library-item-content";


            const title =
                document.createElement("strong");

            title.textContent =
                item.title || item.type || "Prompt";


            const meta =
                document.createElement("small");

            meta.textContent =
                `${item.type || "Prompt"} · ${item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}`;


            const preview =
                document.createElement("p");

            preview.textContent =
                (
                    item.output ||
                    item.compressed ||
                    item.input ||
                    ""
                ).slice(0, 170);


            content.append(
                title,
                meta,
                preview
            );


            const actions =
                document.createElement("div");

            actions.className =
                "library-actions";


            // LOAD

            const load =
                document.createElement("button");

            load.className =
                "small-outline-button";

            load.type = "button";

            load.textContent = "Load";


            load.addEventListener("click", () => {

                if (item.output) {

                    el.completed.value =
                        item.output;

                    updateMeters();

                    updateQuality();

                    setSource("completed");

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

                    el.resultBadge.textContent =
                        "LIBRARY";

                    updateMeters();

                }

                else if (item.input && !item.output) {

                    el.promptInput.value =
                        item.input;

                    updateMeters();

                }


                location.hash = "workspace";

                showToast(
                    "Prompt loaded into workspace."
                );

            });


            // EXPORT

            const download =
                document.createElement("button");

            download.className =
                "small-outline-button";

            download.type = "button";

            download.textContent = "Export";


            download.addEventListener("click", () => {

                const text =
                    item.compressed ||
                    item.output ||
                    item.input ||
                    "";

                downloadFile(
                    `${safeName(item.title)}.txt`,
                    text
                );

            });


            // DELETE

            const remove =
                document.createElement("button");

            remove.className =
                "small-text-button danger-button";

            remove.type = "button";

            remove.textContent = "Delete";


            remove.addEventListener("click", () => {

                history = history.filter(
                    entry => entry.id !== item.id
                );

                saveHistory();

            });


            actions.append(
                load,
                download,
                remove
            );


            card.append(
                content,
                actions
            );


            el.historyList.append(card);

        });

    }


    // ==================================================
    // ANALYTICS
    // ==================================================

    function renderAnalytics() {

        const compressions = history.filter(
            item =>
                item.type === "V4 compression" &&
                item.compressed
        );


        const savedItems = history.filter(
            item =>
                item.saved ||
                item.type === "Saved prompt"
        );


        let tokensSaved = 0;

        const reductions = [];


        compressions.forEach(item => {

            const before =
                estimateTokens(item.input || "");

            const after =
                estimateTokens(item.compressed || "");


            tokensSaved += Math.max(
                0,
                before - after
            );


            if (before > 0) {

                reductions.push(
                    Math.max(
                        0,
                        ((before - after) / before) * 100
                    )
                );

            }

        });


        const average = reductions.length

            ? reductions.reduce(
                (a, b) => a + b,
                0
            ) / reductions.length

            : 0;


        el.analyticsRuns.textContent =
            fmt(compressions.length);

        el.analyticsSaved.textContent =
            fmt(tokensSaved);

        el.analyticsAvg.textContent =
            `${average.toFixed(1)}%`;

        el.analyticsPrompts.textContent =
            fmt(savedItems.length);

    }


    // ==================================================
    // CLEAR HISTORY
    // ==================================================

    el.clearHistory.addEventListener("click", () => {

        if (!history.length) return;


        if (!confirm(
            "Clear all prompts stored in this browser? This cannot be undone."
        )) return;


        history = [];

        saveHistory();

        showToast(
            "Prompt library cleared."
        );

    });


    // ==================================================
    // DARK / LIGHT THEME
    // ==================================================

    function applyTheme(theme) {

        document.body.classList.toggle(
            "light-theme",
            theme === "light"
        );


        el.themeToggle.textContent =
            theme === "light"
                ? "☾"
                : "☀";


        el.themeToggle.setAttribute(
            "aria-label",
            theme === "light"
                ? "Switch to dark theme"
                : "Switch to light theme"
        );


        try {

            localStorage.setItem(
                THEME_KEY,
                theme
            );

        }

        catch (error) {

            // Theme preference is optional.

        }

    }


    let initialTheme = "dark";


    try {

        initialTheme =
            localStorage.getItem(THEME_KEY) || "dark";

    }

    catch (error) {

        // Use dark mode by default.

    }


    applyTheme(initialTheme);


    el.themeToggle.addEventListener("click", () => {

        applyTheme(
            document.body.classList.contains("light-theme")
                ? "dark"
                : "light"
        );

    });


    // ==================================================
    // INITIAL RENDER
    // ==================================================

    updateMeters();

    updateToolMeters();

    updateQuality();

    renderHistory();

    renderAnalytics();

    setSource("completed");

});
