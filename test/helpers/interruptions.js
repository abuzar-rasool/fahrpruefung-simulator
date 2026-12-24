import { POLL } from './browser.js';

export const finished = (page) =>
  page.evaluate(() => {
    startDrive('exam');
    P.hand = true;
    EX.dist = 6000;
    EX.t = 1100;
    exFinish();
  });
export const result = (page) =>
  page
    .waitForFunction(() => SIM.state === 'report' && document.querySelector('#repSummary h1'), null, POLL)
    .then(() =>
      page.evaluate(() => ({
        verdict: document.querySelector('#repSummary h1').dataset.state,
        early: /Vorzeitig/.test(document.getElementById('repSummary').textContent),
        counted: JSON.parse(localStorage.getItem('fahrsimLearn')).examsTaken,
      })),
    );

export const visitor = () => {
  localStorage.setItem('fahrsimConsent', 'no');
  localStorage.fahrsimLearn ||= JSON.stringify({ v: 1, onboardingDone: true });
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput' }];
  window.addEventListener('pageshow', (ev) => ev.persisted && sessionStorage.setItem('cameBack', '1'));
};
