// The app actions the user interface may trigger. The app fills them in at start-up (app/main.js boot), so the
// screens can start or recover a drive without depending on the app layer above them.
export const APP = {
  startDrive: (mode) => {},
  recover: () => {},
};
