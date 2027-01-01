import { defineConfig } from 'vite';

// Relative asset paths, so the build works at a domain root or in a
// subfolder such as GitHub Pages' /moto-racing/.
export default defineConfig({ base: './' });
