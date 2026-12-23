import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 44});

  final double size;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: Image.asset(
          'assets/tetsu-delivery.webp',
          height: size,
          width: size,
          excludeFromSemantics: true,
        ),
      ),
      const SizedBox(width: 12),
      Text(
        'Tetsu Delivery',
        style: Theme.of(
          context,
        ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
      ),
    ],
  );
}

class DriverLogin extends StatefulWidget {
  const DriverLogin({super.key});

  @override
  State<DriverLogin> createState() => _DriverLoginState();
}

class _DriverLoginState extends State<DriverLogin> {
  final form = GlobalKey<FormState>();
  final email = TextEditingController();
  final password = TextEditingController();
  bool busy = false;
  bool hidden = true;
  String? failure;

  Future<void> signIn() async {
    if (busy || !form.currentState!.validate()) return;
    setState(() {
      busy = true;
      failure = null;
    });
    try {
      await Supabase.instance.client.auth.signInWithPassword(
        email: email.text.trim(),
        password: password.text,
      );
      if (mounted) password.clear();
    } on AuthException {
      if (mounted) {
        setState(
          () => failure = 'Revisa el correo y la contraseña de tu cuenta.',
        );
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => failure =
              'No pudimos conectar. Revisa tu conexión e intenta de nuevo.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xfff7f6f4),
    body: SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 430),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Theme(
                  data: Theme.of(context),
                  child: const FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: BrandMark(size: 46),
                  ),
                ),
                if (MediaQuery.sizeOf(context).height > 600 &&
                    MediaQuery.viewInsetsOf(context).bottom == 0)
                  Center(
                    child: Container(
                      width: double.infinity,
                      margin: const EdgeInsets.symmetric(vertical: 18),
                      padding: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(35),
                        color: const Color(0xfffff0e7),
                        border: Border.all(color: const Color(0xffffd5bd)),
                      ),
                      child: const Icon(
                        Icons.delivery_dining,
                        size: 78,
                        color: Color(0xffff7336),
                      ),
                    ),
                  ),
                const SizedBox(height: 16),
                const Text(
                  'Ingresa a tu turno',
                  style: TextStyle(
                    color: Color(0xff171411),
                    fontSize: 32,
                    fontWeight: FontWeight.w900,
                    letterSpacing: -1,
                  ),
                ),
                const SizedBox(height: 18),
                Card(
                  margin: EdgeInsets.zero,
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Form(
                      key: form,
                      child: AutofillGroup(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Text(
                              'Usa la cuenta asignada por Tetsu Burger.',
                            ),
                            const SizedBox(height: 24),
                            TextFormField(
                              controller: email,
                              decoration: const InputDecoration(
                                labelText: 'Correo',
                              ),
                              keyboardType: TextInputType.emailAddress,
                              autofillHints: const [AutofillHints.email],
                              textInputAction: TextInputAction.next,
                              validator: (value) =>
                                  value != null && value.trim().contains('@')
                                  ? null
                                  : 'Escribe tu correo.',
                            ),
                            const SizedBox(height: 16),
                            TextFormField(
                              controller: password,
                              autofillHints: const [AutofillHints.password],
                              decoration: InputDecoration(
                                labelText: 'Contraseña',
                                suffixIcon: IconButton(
                                  tooltip: hidden
                                      ? 'Mostrar contraseña'
                                      : 'Ocultar contraseña',
                                  onPressed: () =>
                                      setState(() => hidden = !hidden),
                                  icon: Icon(
                                    hidden
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                  ),
                                ),
                              ),
                              obscureText: hidden,
                              onFieldSubmitted: (_) => signIn(),
                              validator: (value) => value?.isNotEmpty == true
                                  ? null
                                  : 'Escribe tu contraseña.',
                            ),
                            if (failure != null)
                              Padding(
                                padding: const EdgeInsets.only(top: 12),
                                child: Semantics(
                                  liveRegion: true,
                                  child: Text(
                                    failure!,
                                    style: TextStyle(
                                      color: Theme.of(
                                        context,
                                      ).colorScheme.error,
                                    ),
                                  ),
                                ),
                              ),
                            const SizedBox(height: 24),
                            FilledButton(
                              onPressed: busy ? null : signIn,
                              child: Text(busy ? 'Ingresando…' : 'Ingresar'),
                            ),
                            const SizedBox(height: 14),
                            const Text(
                              'Para recuperar el acceso, contacta al administrador.',
                              textAlign: TextAlign.center,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
