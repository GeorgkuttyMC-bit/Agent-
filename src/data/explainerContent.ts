import type { AgentStageId, VideoLanguage } from '../types/pipeline';

export type ExplainerTargetTab = 'input' | 'orchestrator' | 'media' | 'final' | 'presentation';

export interface GuidedTourStep {
  id: string;
  indexLabel: string;
  shortTitle: string;
  sectionTitle: string;
  targetTab: ExplainerTargetTab;
  targetSubTab?: 'research' | 'script' | 'asset';
  targetStage: AgentStageId;
  summary: string;
  spokenScript: string;
  quickPrompts: string[];
}

export interface GuidedExplainerLocale {
  language: VideoLanguage;
  languageLabel: string;
  botName: string;
  botRoleLabel: string;
  tourTitle: string;
  botGreeting: string;
  voiceLabel: string;
  playLabel: string;
  pauseLabel: string;
  prevLabel: string;
  nextLabel: string;
  replayLabel: string;
  loadingVoiceLabel: string;
  autoAdvanceLabel: string;
  autoSpeakLabel: string;
  closeLabel: string;
  goToSectionLabel: string;
  inputPlaceholder: string;
  sendLabel: string;
  thinkingLabel: string;
  viewingBannerPrefix: string;
  startAutoTourLabel: string;
  steps: GuidedTourStep[];
}

export const GUIDED_EXPLAINER_CONTENT: Record<VideoLanguage, GuidedExplainerLocale> = {
  en: {
    language: 'en',
    languageLabel: 'English',
    botName: 'SceneFlow Guide',
    botRoleLabel: 'Interactive Tour Bot',
    tourTitle: 'Guided Section Assistant',
    botGreeting:
      'Welcome to SceneFlow Studio. First, let me introduce what this Agent website does and what it is used for—then we will walk through every section one by one.',
    voiceLabel: 'Charon · Bold Baritone',
    playLabel: 'Speak',
    pauseLabel: 'Pause',
    prevLabel: 'Previous',
    nextLabel: 'Next Section',
    replayLabel: 'Replay',
    loadingVoiceLabel: 'Voicing...',
    autoAdvanceLabel: 'Auto-Tour',
    autoSpeakLabel: 'Voice On',
    closeLabel: 'Close',
    goToSectionLabel: 'Inspecting',
    inputPlaceholder: 'Ask about any section or say "Take me to Presentations"...',
    sendLabel: 'Send',
    thinkingLabel: 'Navigating and checking section...',
    viewingBannerPrefix: 'Guide Bot is inside',
    startAutoTourLabel: 'Start Full Tour',
    steps: [
      {
        id: 'overview',
        indexLabel: '01',
        shortTitle: 'Website Overview',
        sectionTitle: 'About SceneFlow Studio & Its Use',
        targetTab: 'input',
        targetStage: 'orchestrator',
        summary:
          'SceneFlow Studio—developed by Georgekutty M C—is an autonomous 7-agent AI production platform used to turn any topic, PDF, or URL into fact-checked, narrated AI videos and animated PowerPoint presentations.',
        spokenScript:
          'Welcome to SceneFlow Studio, created and developed by Georgekutty M C. This is an autonomous multi-agent AI production platform built to transform any topic brief, PDF document, or web link into finished, fact-checked documentary videos and animated PowerPoint presentations—available in English, Malayalam, and German. Seven coordinated AI agents handle planning, grounded research, scripting, visual asset matching, neural voiceover, AI video synthesis, and final MP4 editing automatically. You can connect with the developer Georgekutty M C via his LinkedIn profile linked at the bottom of this website. Now let us step through each section in detail.',
        quickPrompts: [
          'What is this website mainly used for?',
          'Start at Section 1: Topic Input',
        ],
      },
      {
        id: 'topic-input',
        indexLabel: '02',
        shortTitle: 'Topic Input',
        sectionTitle: 'Topic Input & Production Setup',
        targetTab: 'input',
        targetStage: 'input',
        summary:
          'We are inside Topic Input. Enter any topic brief, attach a PDF, or add reference URLs, choose English, Malayalam, or German, and pick Higgsfield AI Cinema, free LTX-Video, or 3D animation.',
        spokenScript:
          'First stop: Topic Input. This is where every production begins. Enter any topic brief, attach a PDF document, or add reference URLs. Choose English, Malayalam, or German, pick a bold neural voice persona, and choose Higgsfield cinema presets, free LTX-Video AI diffusion, or 3D characters.',
        quickPrompts: [
          'Which free AI video styles can I choose here?',
          'Take me to Presentations',
        ],
      },
      {
        id: 'research',
        indexLabel: '03',
        shortTitle: 'Research',
        sectionTitle: 'Master Orchestrator & Grounded Research',
        targetTab: 'orchestrator',
        targetSubTab: 'research',
        targetStage: 'research',
        summary:
          'Now inside Agents & Research. The Master Orchestrator locks your thesis and canonical subject keywords while the Research Agent builds a verified Fact Database using Search and URL grounding.',
        spokenScript:
          'Now we are inside Agents and Grounded Research. Once a brief launches, the Master Orchestrator locks strict subject keywords and defines the story arc. Beside it, the Research Agent verifies facts, dates, and exact numbers using Search grounding into the Fact Database here.',
        quickPrompts: [
          'How does it stay strictly on my topic?',
          'Show me Storyboard & Assets next',
        ],
      },
      {
        id: 'storyboard-assets',
        indexLabel: '04',
        shortTitle: 'Assets',
        sectionTitle: 'Storyboard & Visual Asset Prompt Builder',
        targetTab: 'orchestrator',
        targetSubTab: 'asset',
        targetStage: 'asset',
        summary:
          'We are now inside Assets & Storyboard. Inspect scene captions, strictly matched subject photography, custom vector keyframes, and tailored prompts for Higgsfield, LTX-Video, Kling, and Blender.',
        spokenScript:
          'Next is Storyboard and Assets. The Script Agent splits your facts into timed scenes. Then the Asset Agent matches real subject photography, renders custom vector plates, and generates ready prompts for Higgsfield Cinema, LTX-Video, and 3D workflows.',
        quickPrompts: [
          'What media sources are combined in scenes?',
          'Jump to Voice & Video',
        ],
      },
      {
        id: 'voice-video',
        indexLabel: '05',
        shortTitle: 'Voice & Video',
        sectionTitle: 'Studio Voiceover & Scene Clip Engine',
        targetTab: 'media',
        targetStage: 'voiceover',
        summary:
          'Inside Voice & Video, listen to Gemini neural TTS voiceovers per scene, preview Higgsfield LTX-Video AI diffusion or 3D renders, or upload your own external clip into any slot.',
        spokenScript:
          'Moving into Voice and Video. Each scene gets studio-grade Gemini TTS voiceover narration matched to your language and persona. Meanwhile, our Video Engine renders free LTX-Video AI clips, Higgsfield camera moves, or Three.js 3D sequences, and supports custom clip uploads.',
        quickPrompts: [
          'Can I replace a single scene clip?',
          'Go to Final Video assembly',
        ],
      },
      {
        id: 'final-video',
        indexLabel: '06',
        shortTitle: 'Final Video',
        sectionTitle: 'Final MP4 Master Assembly',
        targetTab: 'final',
        targetStage: 'final',
        summary:
          'We have opened Final Video. Review the assembled MP4 master featuring a 1-second cinematic poster intro, burned-in subtitles, chapter markers, and one-click MP4 download.',
        spokenScript:
          'We are now inside Final Video Assembly. The Editing Engine combines your one-second title poster, animated scenes, synchronized voiceovers, and burned-in captions into a chaptered MP4 master ready to preview and download.',
        quickPrompts: [
          'Turn this same video into PowerPoint slides',
          'How do subtitles and chapters work?',
        ],
      },
      {
        id: 'presentations',
        indexLabel: '07',
        shortTitle: 'Presentations',
        sectionTitle: 'Ultra-Creative Animated Presentation Studio',
        targetTab: 'presentation',
        targetStage: 'final',
        summary:
          'Now inside Presentations Studio. Convert the exact same production facts—or a fresh brief—into multi-layout animated slides with five visual themes and real animated .pptx PowerPoint export.',
        spokenScript:
          'Finally, the Animated Presentation Studio. Free Gemini models turn your exact video content or a brand-new brief into diverse slide layouts—including metric spotlights, timelines, and visual splits—with live motion playback and real animated PowerPoint .pptx export.',
        quickPrompts: [
          'Do animations stay inside the downloaded .pptx?',
          'Take me back to Website Overview',
        ],
      },
    ],
  },

  ml: {
    language: 'ml',
    languageLabel: 'മലയാളം (Malayalam)',
    botName: 'സീൻഫ്ലോ ഗൈഡ്',
    botRoleLabel: 'ഇന്ററാക്ടീവ് ചാറ്റ് ബോട്ട്',
    tourTitle: 'സംവേദനാത്മക സെക്ഷൻ ഗൈഡ്',
    botGreeting:
      'സീൻഫ്ലോ സ്റ്റുഡിയോയിലേക്ക് സ്വാഗതം. ആദ്യം ഈ ഏജന്റ് വെബ്സൈറ്റ് എന്താണെന്നും ഇതിന്റെ ഉപയോഗം എന്താണെന്നും പറയാം—തുടർന്ന് ഓരോ വിഭാഗവും വിശദമായി കാണാം.',
    voiceLabel: 'Charon · ഗംഭീര ശബ്ദം',
    playLabel: 'കേൾക്കുക',
    pauseLabel: 'നിർത്തുക',
    prevLabel: 'മുൻപത്തേത്',
    nextLabel: 'അടുത്ത വിഭാഗം',
    replayLabel: 'വീണ്ടും',
    loadingVoiceLabel: 'ശബ്ദം...',
    autoAdvanceLabel: 'ഓട്ടോ ടൂർ',
    autoSpeakLabel: 'ശബ്ദം ഓൺ',
    closeLabel: 'അടയ്ക്കുക',
    goToSectionLabel: 'ഇപ്പോൾ കാണുന്നത്',
    inputPlaceholder: 'ഏതെങ്കിലും വിഭാഗത്തെക്കുറിച്ച് ചോദിക്കൂ...',
    sendLabel: 'അയക്കുക',
    thinkingLabel: 'ബോട്ട് വിഭാഗം പരിശോധിക്കുന്നു...',
    viewingBannerPrefix: 'ഗൈഡ് ബോട്ട് ഇപ്പോൾ ഉള്ളത്',
    startAutoTourLabel: 'മുഴുവൻ ടൂർ തുടങ്ങുക',
    steps: [
      {
        id: 'overview',
        indexLabel: '01',
        shortTitle: 'വെബ്സൈറ്റ് ആമുഖം',
        sectionTitle: 'സീൻഫ്ലോ സ്റ്റുഡിയോയും അതിന്റെ ഉപയോഗവും',
        targetTab: 'input',
        targetStage: 'orchestrator',
        summary:
          'ജോർജ്ജ്കുട്ടി എം. സി. നിർമ്മിച്ച സീൻഫ്ലോ സ്റ്റുഡിയോ, ഏതൊരു വിഷയവും PDF-ഉം വെബ് ലിങ്കും ഉപയോഗിച്ച് വസ്തുതാപരമായ AI വീഡിയോകളും ആനിമേറ്റഡ് PowerPoint (.pptx) പ്രസന്റേഷനുകളും നിർമ്മിക്കുന്ന 7-ഏജന്റ് AI പ്ലാറ്റ്‌ഫോമാണ്.',
        spokenScript:
          'സീൻഫ്ലോ സ്റ്റുഡിയോയിലേക്ക് സ്വാഗതം. ജോർജ്ജ്കുട്ടി എം. സി. വികസിപ്പിച്ചെടുത്ത ഈ മൾട്ടി-ഏജന്റ് AI പ്രൊഡക്ഷൻ പ്ലാറ്റ്‌ഫോമിലൂടെ ഏതൊരു വിഷയമോ PDF ഫയലോ വെബ് ലിങ്കുകളോ നൽകി മലയാളത്തിലും ഇംഗ്ലീഷിലും ജർമ്മനിലും സമ്പൂർണ്ണ AI വീഡിയോകളും ആനിമേറ്റഡ് PowerPoint പ്രസന്റേഷനുകളും നിർമ്മിക്കാൻ സാധിക്കും. ഗവേഷണം, തിരക്കഥ, ചിത്രങ്ങൾ, ശബ്ദലേഖനം, വീഡിയോ എഡിറ്റിംഗ് എന്നിവയെല്ലാം ഏഴ് AI ഏജന്റുകൾ സ്വയം നിർവഹിക്കുന്നു. ഡെവലപ്പറായ ജോർജ്ജ്കുട്ടി എം. സി.-യുടെ LinkedIn പ്രൊഫൈൽ വെബ്സൈറ്റിന്റെ താഴെ നൽകിയിട്ടുണ്ട്. ഇനി നമുക്ക് ഓരോ വിഭാഗവും വിശദമായി കാണാം.',
        quickPrompts: [
          'ഈ വെബ്സൈറ്റ് പ്രധാനമായും എന്തിനാണ് ഉപയോഗിക്കുന്നത്?',
          'Topic Input വിഭാഗത്തിലേക്ക് പോകൂ',
        ],
      },
      {
        id: 'topic-input',
        indexLabel: '02',
        shortTitle: 'വിഷയം',
        sectionTitle: 'ടോപ്പിക് ഇൻപുട്ടും പ്രൊഡക്ഷൻ സെറ്റപ്പും',
        targetTab: 'input',
        targetStage: 'input',
        summary:
          'നമ്മൾ ഇപ്പോൾ Topic Input വിഭാഗത്തിലാണ്. ഇവിടെ വിഷയമോ PDF-ഓ വെബ് ലിങ്കുകളോ നൽകി ഭാഷയും ശബ്ദവും Higgsfield, LTX-Video, അല്ലെങ്കിൽ 3D ശൈലിയും തിരഞ്ഞെടുക്കാം.',
        spokenScript:
          'ആദ്യ വിഭാഗമായ Topic Input ആണിത്. ഇവിടെയാണ് ഓരോ പ്രൊഡക്ഷനും ആരംഭിക്കുന്നത്. നിങ്ങളുടെ വിഷയം ടൈപ്പ് ചെയ്യുകയോ PDF, വെബ് ലിങ്കുകൾ ചേർക്കുകയോ ചെയ്യാം. മലയാളം, ഇംഗ്ലീഷ്, ജർമ്മൻ ഭാഷകളും ശബ്ദവും തിരഞ്ഞെടുത്ത് ഒറ്റ ക്ലിക്കിൽ നിർമ്മാണം തുടങ്ങാം.',
        quickPrompts: [
          'ഇവിടെ ഏതൊക്കെ സൗജന്യ AI വീഡിയോ ശൈലികൾ ഉണ്ട്?',
          'Presentations വിഭാഗത്തിലേക്ക് പോകൂ',
        ],
      },
      {
        id: 'research',
        indexLabel: '03',
        shortTitle: 'ഗവേഷണം',
        sectionTitle: 'മാസ്റ്റർ ഓർക്കസ്ട്രേറ്ററും ഫാക്റ്റ് ഡാറ്റാബേസും',
        targetTab: 'orchestrator',
        targetSubTab: 'research',
        targetStage: 'research',
        summary:
          'Agents & Research വിഭാഗത്തിൽ എത്തിയിരിക്കുന്നു. Master Orchestrator പ്രധാന ആശയവും കീവേഡുകളും ഉറപ്പിക്കുമ്പോൾ, Research Agent തിരച്ചിലിലൂടെ കൃത്യമായ വസ്തുതകൾ ശേഖരിക്കുന്നു.',
        spokenScript:
          'ഞാൻ ഇപ്പോൾ Agents ആൻഡ് Research വിഭാഗത്തിലേക്ക് വന്നിരിക്കുന്നു. Master Orchestrator വിഷയത്തിന്റെ ദിശ നിശ്ചയിക്കുമ്പോൾ, Research Agent ഗൂഗിൾ സെർച്ചിലൂടെ കൃത്യമായ തീയതികളും കണക്കുകളും പരിശോധിച്ച് Fact Database തയ്യാറാക്കുന്നു.',
        quickPrompts: [
          'വിഷയത്തിൽ നിന്ന് മാറാതെ എങ്ങനെ ഉറപ്പാക്കുന്നു?',
          'Assets വിഭാഗം കാണിക്കൂ',
        ],
      },
      {
        id: 'storyboard-assets',
        indexLabel: '04',
        shortTitle: 'അസറ്റുകൾ',
        sectionTitle: 'സ്റ്റോറിബോർഡും വിഷ്വൽ പ്രോംപ്റ്റ് ബിൽഡറും',
        targetTab: 'orchestrator',
        targetSubTab: 'asset',
        targetStage: 'asset',
        summary:
          'Storyboard & Assets വിഭാഗത്തിലാണ് നമ്മൾ. ഓരോ സീനിനുമുള്ള വിവരണം, വിഷയവുമായി യോജിക്കുന്ന ചിത്രങ്ങൾ, വെക്റ്റർ കീഫ്രെയിമുകൾ, Higgsfield/LTX/3D പ്രോംപ്റ്റുകൾ ഇവിടെ കാണാം.',
        spokenScript:
          'അടുത്തതായി Storyboard and Assets വിഭാഗം. Script Agent വസ്തുതകളെ സീനുകളാക്കി മാറ്റുന്നു. തുടർന്ന് Asset Agent വിഷയത്തിന് യോജിച്ച ചിത്രങ്ങളും വെക്റ്റർ കീഫ്രെയിമുകളും Higgsfield, LTX, 3D പ്രോംപ്റ്റുകളും നിർമ്മിക്കുന്നു.',
        quickPrompts: [
          'ഏതൊക്കെ ചിത്രങ്ങളാണ് സീനിൽ ചേർക്കുന്നത്?',
          'Voice & Video വിഭാഗത്തിലേക്ക് പോകൂ',
        ],
      },
      {
        id: 'voice-video',
        indexLabel: '05',
        shortTitle: 'ശബ്ദവും വീഡിയോയും',
        sectionTitle: 'സ്റ്റുഡിയോ വോയ്സ്ഓവറും വീഡിയോ ക്ലിപ്പുകളും',
        targetTab: 'media',
        targetStage: 'voiceover',
        summary:
          'Voice & Video വിഭാഗത്തിൽ Gemini TTS ശബ്ദരേഖകളും, LTX-Video AI അല്ലെങ്കിൽ 3D ക്ലിപ്പുകളും കേൾക്കാനും കാണാനും സ്വന്തം ക്ലിപ്പുകൾ അപ്‌ലോഡ് ചെയ്യാനും സാധിക്കും.',
        spokenScript:
          'ഇപ്പോൾ Voice and Video വിഭാഗത്തിലാണ്. തിരഞ്ഞെടുത്ത ഭാഷയിൽ Gemini TTS ഓരോ സീനിനും സ്റ്റുഡിയോ ശബ്ദം നൽകുന്നു. ഒപ്പം LTX-Video AI, Higgsfield ക്യാമറ ചലനങ്ങൾ, അല്ലെങ്കിൽ 3D അനിമേഷൻ ക്ലിപ്പുകൾ ഇവിടെ റെൻഡർ ചെയ്യുന്നു.',
        quickPrompts: [
          'ഒരു സീനിലെ വീഡിയോ മാത്രം മാറ്റാൻ പറ്റുമോ?',
          'Final Video വിഭാഗത്തിലേക്ക് പോകൂ',
        ],
      },
      {
        id: 'final-video',
        indexLabel: '06',
        shortTitle: 'ഫൈനൽ വീഡിയോ',
        sectionTitle: 'സമ്പൂർണ്ണ MP4 ഫൈനൽ വീഡിയോ',
        targetTab: 'final',
        targetStage: 'final',
        summary:
          'Final Video വിഭാഗം തുറന്നിരിക്കുന്നു. ഇൻട്രോ പോസ്റ്ററും സീനുകളും വോയ്സ്ഓവറും സബ്ടൈറ്റിലുകളും ചേർത്ത സമ്പൂർണ്ണ MP4 വീഡിയോ ഇവിടെ പ്ലേ ചെയ്യാനും ഡൗൺലോഡ് ചെയ്യാനും കഴിയും.',
        spokenScript:
          'നമ്മൾ ഇപ്പോൾ Final Video വിഭാഗത്തിൽ എത്തി. ഇൻട്രോ പോസ്റ്ററും എല്ലാ സീനുകളും ശബ്ദവും സബ്ടൈറ്റിലുകളും സംയോജിപ്പിച്ച് ഒറ്റ MP4 ഫൈനൽ വീഡിയോയായി ഇവിടെ നിന്ന് പ്ലേ ചെയ്യാനും ഡൗൺലോഡ് ചെയ്യാനും സാധിക്കും.',
        quickPrompts: [
          'ഈ വീഡിയോ PowerPoint സ്ലൈഡുകളാക്കുന്നത് എങ്ങനെ?',
          'Presentations വിഭാഗം തുറക്കൂ',
        ],
      },
      {
        id: 'presentations',
        indexLabel: '07',
        shortTitle: 'പ്രസന്റേഷൻ',
        sectionTitle: 'ആനിമേറ്റഡ് പ്രസന്റേഷൻ സ്റ്റുഡിയോ (.pptx)',
        targetTab: 'presentation',
        targetStage: 'final',
        summary:
          'Presentations Studio വിഭാഗത്തിൽ എത്തിയിരിക്കുന്നു. ഇതേ ഉള്ളടക്കമോ പുതിയ വിഷയമോ ഉപയോഗിച്ച് ആകർഷകമായ ആനിമേറ്റഡ് സ്ലൈഡുകളും .pptx PowerPoint ഫയലും സൗജന്യമായി നിർമ്മിക്കാം.',
        spokenScript:
          'അവസാനമായി Presentation Studio. വീഡിയോയിലെ അതേ വസ്തുതകളോ പുതിയ വിഷയമോ ഉപയോഗിച്ച് സൗജന്യ Gemini മോഡലുകൾ ആനിമേറ്റഡ് സ്ലൈഡുകൾ തയ്യാറാക്കുന്നു. യഥാർത്ഥ PowerPoint .pptx ഫയലായി ഡൗൺലോഡ് ചെയ്യാനും സാധിക്കും.',
        quickPrompts: [
          '.pptx ഫയലിൽ അനിമേഷൻ ഉണ്ടാകുമോ?',
          'വെബ്സൈറ്റ് ആമുഖത്തിലേക്ക് മടങ്ങൂ',
        ],
      },
    ],
  },

  de: {
    language: 'de',
    languageLabel: 'Deutsch (German)',
    botName: 'SceneFlow-Assistent',
    botRoleLabel: 'Interaktiver Guide-Bot',
    tourTitle: 'Interaktiver Sektions-Chatbot',
    botGreeting:
      'Willkommen bei SceneFlow Studio. Zuerst gebe ich Ihnen einen kurzen Überblick über diese Agenten-Plattform und ihren Nutzen – danach gehen wir jeden Bereich Schritt für Schritt durch.',
    voiceLabel: 'Charon · Markante Stimme',
    playLabel: 'Anhören',
    pauseLabel: 'Pause',
    prevLabel: 'Zurück',
    nextLabel: 'Nächster Bereich',
    replayLabel: 'Nochmal',
    loadingVoiceLabel: 'Stimme...',
    autoAdvanceLabel: 'Auto-Tour',
    autoSpeakLabel: 'Stimme An',
    closeLabel: 'Schließen',
    goToSectionLabel: 'Aktiver Bereich',
    inputPlaceholder: 'Fragen Sie etwas oder sagen Sie "Gehe zu Präsentationen"...',
    sendLabel: 'Senden',
    thinkingLabel: 'Assistent wechselt in den Bereich...',
    viewingBannerPrefix: 'Guide-Bot erklärt gerade',
    startAutoTourLabel: 'Komplett-Tour starten',
    steps: [
      {
        id: 'overview',
        indexLabel: '01',
        shortTitle: 'Überblick',
        sectionTitle: 'Über SceneFlow Studio & Einsatzzweck',
        targetTab: 'input',
        targetStage: 'orchestrator',
        summary:
          'SceneFlow Studio – entwickelt von Georgekutty M C – ist eine autonome 7-Agenten-KI-Plattform, die Themen, PDFs oder Weblinks automatisch in faktengeprüfte Videos und animierte PowerPoint-Präsentationen (.pptx) verwandelt.',
        spokenScript:
          'Willkommen bei SceneFlow Studio, entwickelt von Georgekutty M C. Diese Plattform ist ein autonomes Multi-Agenten-Produktionsstudio, mit dem Sie aus jedem Thema, PDF oder Weblink faktengeprüfte KI-Videos sowie animierte PowerPoint-Präsentationen auf Deutsch, Englisch oder Malayalam erstellen. Sieben spezialisierte KI-Agenten übernehmen Planung, Recherche, Skript, Bildauswahl, Sprachausgabe, Videosynthese und MP4-Endmontage vollautomatisch. Das LinkedIn-Profil des Entwicklers Georgekutty M C finden Sie ganz unten auf dieser Website. Gehen wir nun jeden Bereich einzeln durch.',
        quickPrompts: [
          'Wofür wird diese Plattform hauptsächlich genutzt?',
          'Weiter zur Themeneingabe',
        ],
      },
      {
        id: 'topic-input',
        indexLabel: '02',
        shortTitle: 'Eingabe',
        sectionTitle: 'Themeneingabe & Produktions-Setup',
        targetTab: 'input',
        targetStage: 'input',
        summary:
          'Wir befinden uns in der Themeneingabe. Geben Sie Ihr Thema, ein PDF oder Weblinks ein, wählen Sie Deutsch, Englisch oder Malayalam und legen Sie Higgsfield-Kino, LTX-Video oder 3D fest.',
        spokenScript:
          'Erste Station: die Themeneingabe. Hier beginnt jede Produktion. Geben Sie ein Thema ein, laden Sie ein PDF hoch oder fügen Sie Referenzlinks hinzu. Wählen Sie Deutsch, Englisch oder Malayalam, bestimmen Sie Ihre Sprecherstimme und starten Sie mit Higgsfield Cinema, freiem LTX-Video oder 3D.',
        quickPrompts: [
          'Welche kostenlosen KI-Videostile gibt es hier?',
          'Zeige mir das Präsentations-Studio',
        ],
      },
      {
        id: 'research',
        indexLabel: '03',
        shortTitle: 'Recherche',
        sectionTitle: 'Master-Orchestrator & Faktendatenbank',
        targetTab: 'orchestrator',
        targetSubTab: 'research',
        targetStage: 'research',
        summary:
          'Jetzt sind wir im Bereich Agents & Recherche. Der Master-Orchestrator verankert These und Fachbegriffe, während der Recherche-Agent geprüfte Fakten über Search-Grounding sammelt.',
        spokenScript:
          'Ich bin in den Bereich Agenten und Faktenrecherche gewechselt. Sobald die Produktion läuft, definiert der Master-Orchestrator den roten Faden. Direkt daneben sammelt der Recherche-Agent geprüfte Kennzahlen und Fakten für Ihre strukturierte Faktendatenbank.',
        quickPrompts: [
          'Wie bleibt das Video streng beim Thema?',
          'Weiter zu Storyboard & Assets',
        ],
      },
      {
        id: 'storyboard-assets',
        indexLabel: '04',
        shortTitle: 'Assets',
        sectionTitle: 'Storyboard & Visueller Prompt-Builder',
        targetTab: 'orchestrator',
        targetSubTab: 'asset',
        targetStage: 'asset',
        summary:
          'Wir sind im Bereich Storyboard & Assets. Prüfen Sie Szenentexte, themenreine Fachfotos, Vektor-Keyframes und maßgeschneiderte Prompts für Higgsfield, LTX-Video und Blender.',
        spokenScript:
          'Als Nächstes Storyboard und Assets. Der Skript-Agent zerlegt alle Fakten in getaktete Szenen. Danach ergänzt der Asset-Agent authentische Fachfotos, Vektor-Keyframes und passende Studio-Prompts für Higgsfield, LTX-Video und 3D.',
        quickPrompts: [
          'Welche Medien werden in den Szenen gemischt?',
          'Gehe zu Stimme & Video',
        ],
      },
      {
        id: 'voice-video',
        indexLabel: '05',
        shortTitle: 'Stimme & Video',
        sectionTitle: 'Studio-Voiceover & KI-Videoclips',
        targetTab: 'media',
        targetStage: 'voiceover',
        summary:
          'In Stimme & Video hören Sie synchronisierte Gemini-TTS-Aufnahmen je Szene, prüfen gerenderte LTX-Video- oder 3D-Clips und laden bei Bedarf eigene Videos hoch.',
        spokenScript:
          'Jetzt befinden wir uns in Stimme und Video. Jede Szene erhält eine klare Gemini-TTS-Sprachspur in Ihrer gewählten Sprache. Gleichzeitig rendert die Video-Engine LTX-Video-KI-Clips, Higgsfield-Kamerafahrten oder Three.js-3D-Szenen.',
        quickPrompts: [
          'Kann ich einzelne Videoclips austauschen?',
          'Weiter zum finalen MP4-Video',
        ],
      },
      {
        id: 'final-video',
        indexLabel: '06',
        shortTitle: 'Endvideo',
        sectionTitle: 'Finaler MP4-Videoschnitt',
        targetTab: 'final',
        targetStage: 'final',
        summary:
          'Wir sind im Bereich Endvideo. Sehen Sie die fertige MP4-Produktion inklusive 1-Sekunden-Titelposter, eingebrannten Untertiteln, Kapitelmarken und direktem Download.',
        spokenScript:
          'Willkommen im Bereich Endvideo. Die Schnitt-Engine verbindet das einsekündige Titelposter, alle Szenenclips, die markante Sprachspur und eingebrannte Untertitel zu einer sofort herunterladbaren MP4-Datei.',
        quickPrompts: [
          'Daraus eine PowerPoint-Präsentation erstellen',
          'Zurück zu den Assets',
        ],
      },
      {
        id: 'presentations',
        indexLabel: '07',
        shortTitle: 'Präsentation',
        sectionTitle: 'Animiertes Präsentations-Studio (.pptx)',
        targetTab: 'presentation',
        targetStage: 'final',
        summary:
          'Wir sind nun im Präsentations-Studio. Verwandeln Sie exakt dieselben Fakten oder ein neues Briefing in animierte Folien mit fünf Designs und echtem .pptx-Export.',
        spokenScript:
          'Zum Abschluss das Präsentations-Studio. Kostenfreie Gemini-Modelle verwandeln Ihre Videoinhalte oder ein neues Thema in abwechslungsreiche Folien-Layouts mit Live-Animationen, Sprachausgabe und echtem PowerPoint-Export als .pptx-Datei.',
        quickPrompts: [
          'Bleiben Animationen in der .pptx-Datei erhalten?',
          'Zurück zum Website-Überblick',
        ],
      },
    ],
  },
};
