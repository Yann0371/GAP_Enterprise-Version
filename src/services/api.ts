// doc-gen-service/src/services/api.ts

import axios from "axios";

// Vous pouvez configurer ici l'URL de base en fonction de vos besoins.
const api = axios.create({
  baseURL: process.env.REACT_APP_API_BASE_URL || "http://localhost:3002"
});

export { api };

