/**
 * The practice the page's drawings show: a made-up one, on a 555-01xx number,
 * the range kept for fiction. The service is that these facts agree everywhere,
 * so the drawings quote them from here. The profile's closing time and the
 * report's Friday change repeat the hours in words: keep them in step.
 */
export const SAMPLE_PRACTICE = {
  name: 'Alder Lane Family Medicine',
  kind: 'Family practice',
  site: 'alderlanefamilymedicine.com',
  headline: 'Primary care for the whole family.',
  care: ['Annual checkups', 'Sick visits', 'Vaccinations', 'Long-term conditions'],
  address: '214 Harbor Road',
  phone: '(617) 555-0142',
  hours: [
    { days: 'Mon to Thu', open: '8 am to 5 pm' },
    { days: 'Fri', open: '8 am to 3 pm' },
    { days: 'Sat, Sun', open: 'Closed' }
  ]
};
