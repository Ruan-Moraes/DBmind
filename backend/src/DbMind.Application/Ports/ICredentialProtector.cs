namespace DbMind.Application.Ports;

public interface ICredentialProtector
{
    string Encrypt(string plainConnectionString);
    string Decrypt(string encryptedPayload);
}
