import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.docscan.app',
  appName: 'DocScan',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#020617',
    },
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#020617',
      showSpinner: false,
    },
  },
};

export default config;
