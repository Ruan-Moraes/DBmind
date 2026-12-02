using System.Security.Cryptography;
using System.Text;
using DbMind.Application.Ports;

namespace DbMind.Infrastructure.Security.Encryption;

/// <summary>
/// Encrypts and decrypts database connection strings using AES-256-GCM (Authenticated Encryption).
/// Every encryption generates a fresh 96-bit cryptographic nonce and a 128-bit authentication tag.
/// </summary>
public sealed class AesGcmCredentialProtector : ICredentialProtector
{
    private const int NonceSizeBytes = 12; // 96-bit nonce recommended by NIST for AES-GCM
    private const int TagSizeBytes = 16;   // 128-bit authentication tag
    private const int KeySizeBytes = 32;   // 256-bit key

    private readonly byte[] _masterKey;

    public AesGcmCredentialProtector(byte[] masterKey)
    {
        ArgumentNullException.ThrowIfNull(masterKey);
        if (masterKey.Length != KeySizeBytes)
        {
            throw new ArgumentException($"AES-256-GCM requires a 32-byte (256-bit) master key, but received {masterKey.Length} bytes.", nameof(masterKey));
        }

        _masterKey = [.. masterKey];
    }

    public static AesGcmCredentialProtector FromBase64Key(string base64Key)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(base64Key);
        byte[] rawKey = Convert.FromBase64String(base64Key);
        return new AesGcmCredentialProtector(rawKey);
    }

    public string Encrypt(string plainConnectionString)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(plainConnectionString);

        byte[] plaintextBytes = Encoding.UTF8.GetBytes(plainConnectionString);
        byte[] nonce = RandomNumberGenerator.GetBytes(NonceSizeBytes);
        byte[] ciphertext = new byte[plaintextBytes.Length];
        byte[] tag = new byte[TagSizeBytes];

        using var aesGcm = new AesGcm(_masterKey, TagSizeBytes);
        aesGcm.Encrypt(nonce, plaintextBytes, ciphertext, tag);

        // Envelope layout: [12-byte Nonce][16-byte Tag][N-byte Ciphertext]
        byte[] payload = new byte[NonceSizeBytes + TagSizeBytes + ciphertext.Length];
        Buffer.BlockCopy(nonce, 0, payload, 0, NonceSizeBytes);
        Buffer.BlockCopy(tag, 0, payload, NonceSizeBytes, TagSizeBytes);
        Buffer.BlockCopy(ciphertext, 0, payload, NonceSizeBytes + TagSizeBytes, ciphertext.Length);

        CryptographicOperations.ZeroMemory(plaintextBytes);
        return Convert.ToBase64String(payload);
    }

    public string Decrypt(string encryptedPayload)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(encryptedPayload);

        byte[] payload = Convert.FromBase64String(encryptedPayload);
        if (payload.Length <= NonceSizeBytes + TagSizeBytes)
        {
            throw new CryptographicException("Invalid encrypted credential payload length.");
        }

        ReadOnlySpan<byte> payloadSpan = payload;
        ReadOnlySpan<byte> nonce = payloadSpan[..NonceSizeBytes];
        ReadOnlySpan<byte> tag = payloadSpan.Slice(NonceSizeBytes, TagSizeBytes);
        ReadOnlySpan<byte> ciphertext = payloadSpan[(NonceSizeBytes + TagSizeBytes)..];

        byte[] plaintextBytes = new byte[ciphertext.Length];

        using var aesGcm = new AesGcm(_masterKey, TagSizeBytes);
        aesGcm.Decrypt(nonce, ciphertext, tag, plaintextBytes);

        try
        {
            return Encoding.UTF8.GetString(plaintextBytes);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintextBytes);
        }
    }
}
