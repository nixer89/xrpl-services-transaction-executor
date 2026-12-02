import { ECDSA, Wallet, decodeSeed } from 'xahau';

//creates the wallet with the key type of the seed itself: a 'sEd...' seed is an ed25519 seed, every other seed is a secp256k1 seed.
//the key type is always given to the library. Without it, the result depends on the default of the library version
//(there are versions which derive an ed25519 key from every seed -> the key would belong to a different account)
export function walletFromSeed(seed: string): Wallet {
    let algorithm:ECDSA = decodeSeed(seed).type === 'ed25519' ? ECDSA.ed25519 : ECDSA.secp256k1;

    return Wallet.fromSeed(seed, { algorithm: algorithm });
}
