// Filmes para Assistir — configuração
// O bloco do Firebase é público por natureza (a segurança está nas regras do Firestore).
// A chave do TMDB só lê dados públicos de filmes.
export const CONFIG = {
  firebase: {
    apiKey: 'AIzaSyB1MpuvPxxrYcNXywmzRhBRGJ7zWkjCzkM',
    authDomain: 'filmes-para-assistir-7351d.firebaseapp.com',
    projectId: 'filmes-para-assistir-7351d',
    storageBucket: 'filmes-para-assistir-7351d.firebasestorage.app',
    messagingSenderId: '825871660960',
    appId: '1:825871660960:web:999ba2403557e8edec56c5',
  },
  tmdbKey: '56250888c87925a42ebe8b69b3c51992',
  // primeiro que responder é usado (os modelos 2.x já foram desativados pelo Google)
  geminiModels: ['gemini-3.5-flash', 'gemini-3.5-flash-lite'],
  // App Check: chave do reCAPTCHA criada para filmes-para-assistir.vercel.app
  recaptchaSiteKey: '6Lc8lEMuAAAAAORMkEAWZaVIt1KhSRSuT7tlpQGi',
  recaptchaType: 'enterprise', // 'enterprise' ou 'v3'
};
