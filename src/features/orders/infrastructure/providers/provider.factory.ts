import { Provider } from '../../domain/order.types';
import { GoogleMailboxProvider } from './google.provider';
import { MicrosoftMailboxProvider } from './microsoft.provider';
import { MailboxProvider, MailboxProviderOptions } from './provider.interface';

export class ProviderRegistry {
  private readonly providers = new Map<Provider, MailboxProvider>();

  register(provider: MailboxProvider): void {
    this.providers.set(provider.provider, provider);
  }

  get(providerType: Provider): MailboxProvider {
    const found = this.providers.get(providerType);
    if (!found) {
      throw new Error(`No mailbox provider registered for ${providerType}`);
    }
    return found;
  }
}

export function createDefaultProviderRegistry(
  options: MailboxProviderOptions = {},
): ProviderRegistry {
  const registry = new ProviderRegistry();
  registry.register(new GoogleMailboxProvider(options));
  registry.register(new MicrosoftMailboxProvider(options));
  return registry;
}
