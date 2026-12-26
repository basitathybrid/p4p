// The words on the Rules & Disclaimer page. SAMPLE stays true until the final wording is in:
// it puts a note on the page, so nobody takes the sample for the real rules.
// To finish: replace each `text` (a list is several paragraphs), set UPDATED and turn SAMPLE off.

export const SAMPLE = true
export const UPDATED = ''

const soon = ['Sample text. The final wording goes here.']

export const LEGAL_PARTS = [
  {
    id: 'rules',
    label: 'Rules',
    sections: [
      { title: 'Who can join', text: soon },
      { title: 'One account per player', text: soon },
      { title: 'Points and rewards', text: soon },
      { title: 'Cashback', text: soon },
      { title: 'Game credit', text: soon },
      { title: 'Closing an account', text: soon },
    ],
  },
  {
    id: 'disclaimer',
    label: 'Disclaimer',
    sections: [
      { title: 'About Play4Perks', text: soon },
      { title: 'Games and payments', text: soon },
      { title: 'Playing responsibly', text: soon },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy',
    sections: [
      { title: 'What we collect', text: soon },
      { title: 'How we use it', text: soon },
      { title: 'How to contact us', text: soon },
    ],
  },
]

export const partFrom = (id) => LEGAL_PARTS.find((part) => part.id === id) || LEGAL_PARTS[0]
