/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { render } from 'preact';
import { useState, useCallback } from 'preact/hooks';
import { html } from 'htm/preact';
import { GoogleGenAI } from '@google/genai';
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx';
import saveAs from 'file-saver';


const ai = new GoogleGenAI({apiKey: process.env.API_KEY});
const MODEL_NAME = 'gemini-2.5-flash';

const stepDescriptions = [
    "Provide Context", "Generate Draft", "Refine Intro", "SEO Meta", "Fix Voice", "Proofread", "Adjust Readability", "Download Document"
];

const App = () => {
    const [step, setStep] = useState(1);
    const [maxStepReached, setMaxStepReached] = useState(1);
    const [projectMemory, setProjectMemory] = useState('');
    const [blogInputs, setBlogInputs] = useState({ title: '', details: '', type: 'Case Study', searchTerm: '' });
    const [blogContent, setBlogContent] = useState('');
    const [metaDescription, setMetaDescription] = useState('');
    const [proofreadChanges, setProofreadChanges] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [lastCopied, setLastCopied] = useState(null);

    const handleCopy = useCallback((text, id) => {
        navigator.clipboard.writeText(text).then(() => {
            setLastCopied(id);
            setTimeout(() => setLastCopied(null), 2000);
        });
    }, []);

    const handleNextStep = useCallback(() => {
        setStep(prev => {
            const nextStep = Math.min(prev + 1, 8);
            setMaxStepReached(currentMax => Math.max(currentMax, nextStep));
            return nextStep;
        });
    }, []);
    const handlePrevStep = useCallback(() => setStep(prev => Math.max(prev - 1, 1)), []);
    
    const runStream = useCallback(async (prompt) => {
        if (!blogContent.trim()) {
            setError("The blog post you'd like me to revise is missing!");
            return;
        }
        setIsLoading(true);
        setError('');
        try {
            const response = await ai.models.generateContentStream({
                model: MODEL_NAME,
                contents: prompt,
            });

            let fullText = '';
            for await (const chunk of response) {
                fullText += chunk.text;
            }

            if (fullText.trim()) {
                setBlogContent(fullText);
                handleNextStep();
            } else {
                setError('The model returned an empty response. Your content was not changed.');
            }
        } catch (e) {
            setError(e.message);
        } finally {
            setIsLoading(false);
        }
    }, [blogContent, handleNextStep]);

    const runSingle = useCallback(async (prompt, targetStateSetter) => {
        if (!blogContent.trim()) {
            setError("The blog post you'd like me to act on is missing!");
            return;
        }
        setIsLoading(true);
        setError('');
        try {
            const response = await ai.models.generateContent({
                model: MODEL_NAME,
                contents: prompt,
            });
            targetStateSetter(response.text);
            handleNextStep();
        } catch (e) {
            setError(e.message);
        } finally {
            setIsLoading(false);
        }
    }, [blogContent, handleNextStep]);

    const handleGenerateBlog = useCallback(() => {
        const prompt = `You are an expert content writer for https://neoquant.com/
Your task is to create engaging, informative, and SEO-optimized blog posts about ${blogInputs.details}.
You don't like fluff, you write in a conversational tone, and you avoid using repetitive words, phrases, and introductory lines.

Please write a ${blogInputs.type} blog post of 1600 word count on the topic of "${blogInputs.title}", targeting the search term "${blogInputs.searchTerm}".
Remember to maintain a professional yet conversational tone, and focus on providing value to readers interested in ${blogInputs.details}.

Include in this BLOG, you need to pick ONE most appropriate project from the project descriptions below as a reference and include it in the BLOG.

--- PROJECT DESCRIPTIONS START ---
${projectMemory}
--- PROJECT DESCRIPTIONS END ---

Note:
Please pick the most suited/exact 1 Project Case study from memory.
Write like a clear-thinking human speaking to another human.
Avoid robotic phrases like ‘in today’s fast-paced world’, ‘leveraging synergies’, or ‘furthermore’.
Skip unnecessary dashes (—), quotation marks (“”), and corporate buzzwords like ‘cutting-edge’, ‘robust’, or ‘seamless experience’.
No AI tone. No fluff. No filler.`;
        
        (async () => {
            setIsLoading(true);
            setError('');
            setBlogContent('');
            try {
                const response = await ai.models.generateContentStream({
                    model: MODEL_NAME,
                    contents: prompt,
                });
                let currentContent = '';
                for await (const chunk of response) {
                    currentContent += chunk.text;
                    setBlogContent(currentContent);
                }
                if (currentContent.trim()){
                    handleNextStep();
                } else {
                     setError('The model returned an empty response. Please try again.');
                }
            } catch (e) {
                setError(e.message);
            } finally {
                setIsLoading(false);
            }
        })();
    }, [blogInputs, projectMemory, handleNextStep]);

    const handleRefineIntro = useCallback(() => {
        const prompt = `Please revise the intro sentence of the following blog post to use an analogy instead. Maintain the same word count of 1600 words.\n\n---\n\n${blogContent}`;
        runStream(prompt);
    }, [blogContent, runStream]);

    const handleGenerateMeta = useCallback(() => {
        const prompt = `Please write an SEO meta description for the following article targeting the keyword "${blogInputs.searchTerm}" and shoot for 110-120 characters.\n\n---\n\n${blogContent}`;
        runSingle(prompt, setMetaDescription);
    }, [blogContent, blogInputs.searchTerm, runSingle]);

    const handleFixPassiveVoice = useCallback(() => {
        const prompt = `Please revise the below blog paragraphs so that it is no longer written in the passive voice. Maintain the same 1600 word count.\n\n---\n\n${blogContent}`;
        runStream(prompt);
    }, [blogContent, runStream]);

    const handleProofread = useCallback(async () => {
        if (!blogContent.trim()) {
            setError("The blog post you'd like me to proofread is missing!");
            return;
        }
        const prompt = `First, please fix any spelling errors, grammar mistakes, or typos in the following text.
Second, after the corrected text, provide a bulleted list of the changes you made and why. Use '---' as a separator between the corrected text and the list of changes.

--- BLOG POST START ---
${blogContent}
--- BLOG POST END ---`;
        setIsLoading(true);
        setError('');
        setProofreadChanges('');
        try {
            const response = await ai.models.generateContent({
                model: MODEL_NAME,
                contents: prompt,
            });
            const responseText = response.text;
            const separator = '---';
            const separatorIndex = responseText.lastIndexOf(separator);

            let newContent = '';
            let newChanges = '';

            if (separatorIndex !== -1) {
                newContent = responseText.substring(0, separatorIndex).trim();
                newChanges = responseText.substring(separatorIndex + separator.length).trim();
            } else {
                newContent = responseText.trim();
                newChanges = 'No changes were listed by the model.';
            }

            if (newContent) {
                setBlogContent(newContent);
            }

            setProofreadChanges(newChanges || 'No specific changes were highlighted.');
            handleNextStep();
        } catch(e) {
            setError(e.message);
        } finally {
            setIsLoading(false);
        }
    }, [blogContent, handleNextStep]);

    const handleAdjustReadability = useCallback(() => {
        const prompt = `Please revise this blog post to achieve a Flesch reading ease score of 65 to 70, keeping the same word count of 1600.\n\n---\n\n${blogContent}`;
        runStream(prompt);
    }, [blogContent, runStream]);

    const handleDownloadDocx = useCallback(() => {
        if (!blogContent) return;

        try {
            const docChildren = [];

            // Add the main title
            docChildren.push(new Paragraph({
                children: [new TextRun({
                    text: blogInputs.title,
                    bold: true,
                    size: 48, // 24pt
                })],
                heading: HeadingLevel.TITLE,
                spacing: { after: 480 }, // 24pt
            }));

            const lines = blogContent.split('\n');

            lines.forEach(line => {
                const trimmedLine = line.trim();
                if (trimmedLine === '') {
                    // This creates a blank line for spacing between paragraphs
                    docChildren.push(new Paragraph({ text: '' }));
                    return;
                }
                
                // Check for headings
                if (trimmedLine.startsWith('### ')) {
                    docChildren.push(new Paragraph({
                        text: trimmedLine.substring(4),
                        heading: HeadingLevel.HEADING_3,
                        style: "heading3",
                        children: [new TextRun({ text: trimmedLine.substring(4), bold: true, size: 24 })],
                        spacing: { after: 240, before: 240 },
                    }));
                    return;
                }

                if (trimmedLine.startsWith('## ')) {
                    docChildren.push(new Paragraph({
                        text: trimmedLine.substring(3),
                        heading: HeadingLevel.HEADING_2,
                        style: "heading2",
                        children: [new TextRun({ text: trimmedLine.substring(3), bold: true, size: 28 })],
                        spacing: { after: 240, before: 240 },
                    }));
                    return;
                }

                // Handle paragraphs with inline bold text
                const parts = trimmedLine.split('**');
                const textRuns = parts.map((part, index) => {
                    const isBold = index % 2 === 1;
                    return new TextRun({
                        text: part,
                        bold: isBold,
                        size: 22 // 11pt
                    });
                });

                docChildren.push(new Paragraph({
                    children: textRuns,
                    spacing: { after: 200 } // 10pt spacing after paragraphs
                }));
            });


            const doc = new Document({
                sections: [{
                    properties: {},
                    children: docChildren,
                }],
            });

            Packer.toBlob(doc).then(blob => {
                const fileName = blogInputs.title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'blog-post';
                saveAs(blob, `${fileName}.docx`);
            }).catch(err => {
                setError(`Failed to generate document: ${err.message}`);
            });
        } catch (err) {
            setError(`Error creating document: ${err.message}`);
        }
    }, [blogContent, blogInputs.title]);

    const renderStep = () => {
        switch (step) {
            case 1:
                return html`
                    <h2>Step 1: Provide Project Context</h2>
                    <p>Paste all your project case studies here. This information will be used as a reference for generating the blog post.</p>
                    <textarea id="projectMemory" aria-label="Project case studies" class="large-textarea" value=${projectMemory} onInput=${(e) => setProjectMemory(e.target.value)} placeholder="Paste your project details here..."></textarea>
                    <button onClick=${handleNextStep} disabled=${!projectMemory.trim()}>Save and Continue</button>
                `;
            case 2:
                return html`
                    <h2>Step 2: Generate Initial Draft</h2>
                    <p>Provide details for the blog post you want to create.</p>
                    <div class="form-grid">
                        <label for="title">Blog Title</label>
                        <input id="title" type="text" value=${blogInputs.title} onInput=${(e) => setBlogInputs({...blogInputs, title: e.target.value})} placeholder="e.g., The Future of AI in Fintech" />
                        <label for="details">Blog Details</label>
                        <textarea id="details" value=${blogInputs.details} onInput=${(e) => setBlogInputs({...blogInputs, details: e.target.value})} placeholder="Describe the key points, target audience, and desired tone..."></textarea>
                        <label for="type">Blog Type</label>
                        <select id="type" value=${blogInputs.type} onChange=${(e) => setBlogInputs({...blogInputs, type: e.target.value})}>
                            <option>Case Study</option>
                            <option>Listicle</option>
                            <option>How-To Guide</option>
                            <option>Thought Leadership</option>
                        </select>
                        <label for="searchTerm">Target Search Term</label>
                        <input id="searchTerm" type="text" value=${blogInputs.searchTerm} onInput=${(e) => setBlogInputs({...blogInputs, searchTerm: e.target.value})} placeholder="e.g., AI in fintech" />
                    </div>
                    ${blogContent ? html`
                        <h3>Generated Blog Post:</h3>
                        <textarea class="large-textarea" readonly value=${blogContent}></textarea>
                    ` : ''}
                    <button onClick=${handleGenerateBlog} disabled=${!blogInputs.title.trim() || !blogInputs.details.trim()}>Generate Blog</button>
                `;
            case 3:
                return html`
                    <h2>Step 3: Refine Introduction</h2>
                    <p>Revise the introduction to use an analogy. The rest of the post will be adjusted to maintain the same word count.</p>
                    <textarea class="large-textarea" aria-label="Blog Content" value=${blogContent} onInput=${(e) => setBlogContent(e.target.value)}></textarea>
                    <button onClick=${handleRefineIntro}>Refine Introduction</button>
                `;
            case 4:
                return html`
                    <h2>Step 4: Generate SEO Meta Description</h2>
                    <p>Generate a meta description to improve search engine visibility for the keyword: <strong>${blogInputs.searchTerm}</strong></p>
                    <textarea class="large-textarea" aria-label="Blog Content" readonly>${blogContent}</textarea>
                    ${metaDescription && html`
                        <div class="output-area">
                            <strong>Meta Description:</strong> ${metaDescription}
                            <button class="secondary" style="margin-left: 1rem; padding: 0.2rem 0.5rem;" onClick=${() => handleCopy(metaDescription, 'meta')}>
                                ${lastCopied === 'meta' ? 'Copied!' : 'Copy'}
                            </button>
                        </div>
                    `}
                    <div class="button-group">
                      <button onClick=${handleGenerateMeta}>Generate Meta Description</button>
                    </div>
                `;
            case 5:
                return html`
                    <h2>Step 5: Fix Passive Voice</h2>
                    <p>Revise the post to use a more active and engaging voice.</p>
                    <textarea class="large-textarea" aria-label="Blog Content" value=${blogContent} onInput=${(e) => setBlogContent(e.target.value)}></textarea>
                    <div class="button-group">
                        <button onClick=${handleFixPassiveVoice}>Fix Passive Voice</button>
                        <button class="secondary" onClick=${handleNextStep}>Skip Step</button>
                    </div>
                `;
            case 6:
                return html`
                    <h2>Step 6: Proofread</h2>
                    <p>Correct spelling, grammar, and typos. The changes will be listed below.</p>
                    <textarea class="large-textarea" aria-label="Blog Content" value=${blogContent} onInput=${(e) => setBlogContent(e.target.value)}></textarea>
                    ${proofreadChanges && html`
                        <h3>Changes Made:</h3>
                        <div class="output-area changes">${proofreadChanges}</div>
                    `}
                    <div class="button-group">
                      <button onClick=${handleProofread}>Proofread & List Changes</button>
                      <button class="secondary" onClick=${handleNextStep}>Skip Step</button>
                    </div>
                `;
            case 7:
                return html`
                    <h2>Step 7: Adjust Readability</h2>
                    <p>Revise the blog post to target a Flesch reading ease score of 65-70, making it more accessible to a broader audience.</p>
                    <textarea class="large-textarea" aria-label="Blog Content" value=${blogContent} onInput=${(e) => setBlogContent(e.target.value)}></textarea>
                    <div class="button-group">
                        <button onClick=${handleAdjustReadability}>Adjust Readability</button>
                        <button class="secondary" onClick=${handleNextStep}>Skip Step</button>
                    </div>
                `;
            case 8:
                return html`
                    <h2>Step 8: Download Your Document</h2>
                    <p>Your blog post is ready! Download it as a formatted .docx file.</p>
                    <textarea class="large-textarea" readonly aria-label="Final Blog Content">${blogContent}</textarea>
                     <div class="final-actions">
                         <button onClick=${handleDownloadDocx}>Download as .docx</button>
                     </div>
                `;
        }
    };
    
    return html`
        <div class="container">
            <header>
                <h1>AI Blog Post Generator</h1>
                <p>Follow the steps to generate and refine a high-quality blog post.</p>
            </header>
            
            <div class="progress-bar">
                ${stepDescriptions.map((desc, index) => html`
                    <div class="step ${step === index + 1 ? 'active' : ''} ${step > index + 1 ? 'completed' : ''}">
                        <div class="step-number">${index + 1}</div>
                        <div class="step-name">${desc}</div>
                    </div>
                `)}
            </div>

            <main class="content-wrapper">
                ${error && html`<div class="error-message">${error}</div>`}
                ${isLoading ? html`<div class="loader"></div>` : renderStep()}
                
                ${!isLoading && html`
                    <div class="step-nav">
                        ${step > 1 && html`<button class="secondary" onClick=${handlePrevStep}>Back</button>`}
                        ${step < maxStepReached && step < 8 && html`<button onClick=${handleNextStep}>Next Step</button>`}
                    </div>
                `}
            </main>
        </div>
    `;
};

render(html`<${App} />`, document.getElementById('root'));