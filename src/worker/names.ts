const modifiers = [
  "Skibidi", "Sigma", "Rizzed", "Ohio", "Delulu", "Goofy", "Sus", "Aura",
  "Bingus", "Bongus", "Yeeted", "Unc", "Based", "Cursed", "Cooked", "Cracked",
  "Yapping", "Bussin", "Sussy", "Giga", "Glitched", "Womp", "Drippy", "Salty",
  "Turbo", "Mega", "Ultra", "Cosmic", "Feral", "Soggy", "Crunchy", "Toasted",
  "Bonk", "Doom", "Meme", "Dank", "Lowkey", "Highkey", "NoCap", "Chaotic",
  "Boba", "Spicy", "Crispy", "Sleepy", "Smol", "Chonky", "Silly", "Sneaky",
  "Wobbly", "Speedy", "Zesty", "Bouncy", "Jumbo", "Janky", "Pixel", "Cheeky",
  "Noodle", "Disco", "Goblin", "Zoomer", "Bling", "Dizzy", "Unhinged", "Shiny",
];

const nouns = [
  "Rizzler", "Yapper", "Chad", "NPC", "Gremlin", "Goober", "Skrunkly", "Baller",
  "Waffle", "Nugget", "Dumpling", "Pickle", "Bean", "Toast", "Tater", "Burrito",
  "Capybara", "Axolotl", "Gecko", "Pigeon", "Possum", "Shrimp", "Goose", "Ferret",
  "Gnocchi", "Cannoli", "Mochi", "Taco", "Pancake", "Bagel", "Pudding", "Ravioli",
  "Wizard", "Bandit", "Menace", "Overlord", "Gobbo", "Goblin", "Warlord", "Legend",
  "Toaster", "Router", "Keyboard", "Fork", "Spoon", "Sock", "Fridge", "Croissant",
  "Sardine", "Rat", "Hamster", "Duck", "Worm", "Walrus", "Meerkat", "Moth",
  "Dingus", "Bambino", "Burbler", "Goonlet", "Beeper", "Bonker", "Biscuit", "Doofus",
];

export function randomName(taken: Set<string>) {
  const total = modifiers.length * nouns.length;
  const start = Math.floor(Math.random() * total);
  for (let offset = 0; offset < total; offset++) {
    const i = (start + offset) % total;
    const name = modifiers[Math.floor(i / nouns.length)] + " " + nouns[i % nouns.length];
    if (!taken.has(name.toLowerCase())) return name;
  }
  throw new Error("No available cursor names");
}
